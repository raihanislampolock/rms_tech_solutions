
import { AppDataSource } from "../../../init";
import { RmsItemStockModel } from "../models/rms.itemstock.model";
import { RmsSerialEventModel } from "../models/rms.serial-event.model";
import { RmsSerialNumberModel } from "../models/rms.serial-number.model";
import { RmsPurchaseItemModel } from "../models/rms.purchase.item.model";

export class RmsSerialService {

    // =========================================================
    // 1. GET ITEMS AVAILABLE FOR SERIAL RECONCILIATION
    // =========================================================
    public async getReconciliationOptions(): Promise<any[]> {
        return AppDataSource.query(`
            SELECT
                i.id AS "itemId",
                i."itemName",
                i."itemModel",
                COALESCE(st."onHandQuantity", 0) AS "onHandQuantity",

                COUNT(sn.id) FILTER (
                    WHERE sn.status IN ('IN_STOCK', 'RESERVED')
                ) AS "taggedInStock",

                GREATEST(
                    COALESCE(st."onHandQuantity", 0) -
                    COUNT(sn.id) FILTER (
                        WHERE sn.status IN ('IN_STOCK', 'RESERVED')
                    ),
                    0
                ) AS "untaggedInStock"

            FROM public.rms_items i

            LEFT JOIN public.rms_item_stocks st
                ON st."itemId" = i.id

            LEFT JOIN public.rms_serial_numbers sn
                ON sn."itemId" = i.id

            GROUP BY
                i.id,
                i."itemName",
                i."itemModel",
                st."onHandQuantity"

            HAVING
                COALESCE(st."onHandQuantity", 0) >
                COUNT(sn.id) FILTER (
                    WHERE sn.status IN ('IN_STOCK', 'RESERVED')
                )

            ORDER BY i."itemName" ASC
        `);
    }


    // =========================================================
    // 2. GET PURCHASE LINES FOR SELECTED ITEM
    // =========================================================
    public async getPurchaseLines(itemId: number): Promise<any[]> {
        return AppDataSource.query(`
            SELECT
                pi.id AS "purchaseItemId",
                pi."purchaseId",
                p."purchaseNumber",
                pi.quantity,
                pi."unitPrice",
                COUNT(sn.id) AS "registeredSerialCount"

            FROM public.rms_purchase_items pi

            JOIN public.rms_purchases p
                ON p.id = pi."purchaseId"

            LEFT JOIN public.rms_serial_numbers sn
                ON sn."purchaseItemId" = pi.id

            WHERE pi."itemId" = $1

            GROUP BY
                pi.id,
                pi."purchaseId",
                p."purchaseNumber",
                p."createdAt",
                pi.quantity,
                pi."unitPrice"

            HAVING COUNT(sn.id) < pi.quantity

            ORDER BY
                p."createdAt" DESC,
                pi.id DESC
        `, [itemId]);
    }


    // =========================================================
    // 3. GET AVAILABLE SERIAL NUMBERS
    // =========================================================
    public async getAvailable(
        itemId: number
    ): Promise<{ serialNumber: string }[]> {

        return AppDataSource.getRepository(RmsSerialNumberModel).find({
            where: {
                itemId,
                status: "IN_STOCK"
            },
            select: ["serialNumber"],
            order: {
                serialNumber: "ASC"
            }
        });
    }


    // =========================================================
    // 4. GET SERIAL NUMBER HISTORY
    // =========================================================
    public async getHistory(
        serialNumber: string
    ): Promise<any | null> {

        const [serial] = await AppDataSource.query(`
            SELECT
                s.*,
                i."itemName",
                i."itemModel",
                i."itemType"

            FROM public.rms_serial_numbers s

            JOIN public.rms_items i
                ON i.id = s."itemId"

            WHERE s."serialNumber" = $1
        `, [serialNumber]);

        if (!serial) {
            return null;
        }

        const events = await AppDataSource.query(`
            SELECT
                e.*,

                CASE
                    WHEN e."referenceType" = 'PURCHASE'
                        THEN p."purchaseNumber"

                    WHEN e."referenceType" = 'CHALLAN'
                        THEN c."challanNumber"

                    WHEN e."referenceType" = 'INVOICE'
                        THEN i."invoiceNumber"

                    WHEN e."referenceType" = 'RETURN'
                        THEN CONCAT(
                            'Return against ',
                            c."challanNumber"
                        )

                    ELSE NULL
                END AS "referenceNumber"

            FROM public.rms_serial_events e

            LEFT JOIN public.rms_purchases p
                ON e."referenceType" = 'PURCHASE'
                AND p.id = e."referenceId"

            LEFT JOIN public.rms_challans c
                ON (
                    e."referenceType" = 'CHALLAN'
                    AND c.id = e."referenceId"
                )
                OR (
                    e."referenceType" = 'RETURN'
                    AND c.id = e."referenceId"
                )

            LEFT JOIN public.rms_invoices i
                ON e."referenceType" = 'INVOICE'
                AND i.id = e."referenceId"

            WHERE e."serialId" = $1

            ORDER BY
                e."createdAt" ASC,
                e.id ASC
        `, [serial.id]);

        return {
            ...serial,
            events
        };
    }


    // =========================================================
    // 5. RETURN DELIVERED SERIAL NUMBERS TO STOCK
    // =========================================================
    public async returnSerials(
        serialNumbers: string[],
        note: string,
        createdBy: string
    ): Promise<void> {

        const normalized = serialNumbers
            .map(value => value.trim())
            .filter(Boolean)
            .sort();

        if (
            normalized.length !== serialNumbers.length ||
            new Set(normalized).size !== normalized.length
        ) {
            throw new Error(
                "Serial numbers must be non-empty and unique"
            );
        }

        const qr = AppDataSource.createQueryRunner();

        await qr.connect();
        await qr.startTransaction();

        try {

            for (const serialNumber of normalized) {

                // Lock serial directly using PostgreSQL
                const rows = await qr.query(`
                    SELECT *
                    FROM public.rms_serial_numbers
                    WHERE "serialNumber" = $1
                    FOR UPDATE
                `, [serialNumber]);

                const serial = rows[0] as
                    RmsSerialNumberModel | undefined;

                if (!serial || serial.status !== "DELIVERED") {
                    throw new Error(
                        `Serial ${serialNumber} is not currently delivered`
                    );
                }

                // Update serial status
                serial.status = "IN_STOCK";
                serial.customerName = null;

                await qr.manager.save(
                    RmsSerialNumberModel,
                    serial
                );

                // Atomically increase stock.
                // UPSERT also handles a missing stock row safely.
                await qr.query(`
                    INSERT INTO public.rms_item_stocks (
                        "itemId",
                        "onHandQuantity",
                        "reservedQuantity",
                        "availableQuantity"
                    )
                    VALUES ($1, 1, 0, 1)

                    ON CONFLICT ("itemId")
                    DO UPDATE SET
                        "onHandQuantity" =
                            COALESCE(
                                public.rms_item_stocks."onHandQuantity",
                                0
                            ) + 1,

                        "availableQuantity" =
                            COALESCE(
                                public.rms_item_stocks."availableQuantity",
                                0
                            ) + 1
                `, [serial.itemId]);

                // Record return event
                await qr.manager.save(
                    RmsSerialEventModel,
                    {
                        serialId: serial.id,
                        itemId: serial.itemId,
                        eventType: "RETURN",
                        referenceType: "RETURN",
                        referenceId: serial.challanId,
                        note: note || "Returned to sellable stock",
                        createdBy
                    }
                );
            }

            await qr.commitTransaction();

        } catch (error) {

            await qr.rollbackTransaction();
            throw error;

        } finally {

            await qr.release();
        }
    }


    // =========================================================
    // 6. RECONCILE EXISTING QUANTITY-ONLY STOCK WITH SERIALS
    // =========================================================
    public async reconcile(
        itemId: number,
        purchaseItemId: number,
        serialNumbers: string[],
        note: string,
        createdBy: string
    ): Promise<void> {

        const normalized = serialNumbers
            .map(value => value.trim())
            .filter(Boolean)
            .sort();

        // Validate inputs
        if (
            !Number.isInteger(itemId) ||
            itemId <= 0 ||
            !Number.isInteger(purchaseItemId) ||
            purchaseItemId <= 0 ||
            normalized.length === 0 ||
            normalized.length !== serialNumbers.length ||
            new Set(normalized).size !== normalized.length
        ) {
            throw new Error(
                "Provide an item, purchase line, and unique non-empty serial numbers"
            );
        }

        const qr = AppDataSource.createQueryRunner();

        await qr.connect();
        await qr.startTransaction();

        try {

            // -------------------------------------------------
            // STEP 1: LOCK PURCHASE ITEM
            // -------------------------------------------------
            const purchaseRows = await qr.query(`
                SELECT *
                FROM public.rms_purchase_items
                WHERE id = $1
                AND "itemId" = $2
                FOR UPDATE
            `, [purchaseItemId, itemId]);

            const purchaseItem = purchaseRows[0] as
                RmsPurchaseItemModel | undefined;

            if (!purchaseItem) {
                throw new Error(
                    "Purchase line does not belong to the selected item"
                );
            }


            // -------------------------------------------------
            // STEP 2: LOCK ITEM STOCK
            // -------------------------------------------------
            // Direct SQL avoids TypeORM relation joins
            // when acquiring pessimistic locks.
            const stockRows = await qr.query(`
                SELECT *
                FROM public.rms_item_stocks
                WHERE "itemId" = $1
                FOR UPDATE
            `, [itemId]);

            const stock = stockRows[0] as
                RmsItemStockModel | undefined;

            if (!stock) {
                throw new Error(
                    "No quantity-only stock exists for this item"
                );
            }


            // -------------------------------------------------
            // STEP 3: CHECK UNTAGGED STOCK QUANTITY
            // -------------------------------------------------
            const tagged = await qr.manager.count(
                RmsSerialNumberModel,
                {
                    where: [
                        {
                            itemId,
                            status: "IN_STOCK"
                        },
                        {
                            itemId,
                            status: "RESERVED"
                        }
                    ]
                }
            );

            const untagged =
                Number(stock.onHandQuantity || 0) - tagged;

            if (normalized.length > untagged) {
                throw new Error(
                    `Only ${Math.max(untagged, 0)} untagged on-hand units are available to reconcile`
                );
            }


            // -------------------------------------------------
            // STEP 4: CHECK PURCHASE LINE QUANTITY
            // -------------------------------------------------
            const registeredForPurchase =
                await qr.manager.count(
                    RmsSerialNumberModel,
                    {
                        where: {
                            purchaseItemId
                        }
                    }
                );

            const purchaseQuantity =
                Number(purchaseItem.quantity || 0);

            if (
                registeredForPurchase + normalized.length >
                purchaseQuantity
            ) {
                throw new Error(
                    `Purchase line has only ${Math.max(
                        purchaseQuantity - registeredForPurchase,
                        0
                    )} unregistered units`
                );
            }


            // -------------------------------------------------
            // STEP 5: GET PURCHASE SUPPLIER
            // -------------------------------------------------
            const purchase = await qr.query(`
                SELECT "supplierName"
                FROM public.rms_purchases
                WHERE id = $1
            `, [purchaseItem.purchaseId]);


            // -------------------------------------------------
            // STEP 6: REGISTER SERIAL NUMBERS
            // -------------------------------------------------
            for (const serialNumber of normalized) {

                const serial = await qr.manager.save(
                    RmsSerialNumberModel,
                    {
                        serialNumber,
                        itemId,
                        status: "IN_STOCK",
                        purchaseId: purchaseItem.purchaseId,
                        purchaseItemId,
                        supplierName: purchase[0]?.supplierName
                    }
                );


                // -------------------------------------------------
                // STEP 7: RECORD SERIAL EVENT
                // -------------------------------------------------
                await qr.manager.save(
                    RmsSerialEventModel,
                    {
                        serialId: serial.id,
                        itemId,
                        eventType: "OPENING_STOCK_RECONCILIATION",
                        referenceType: "PURCHASE",
                        referenceId: purchaseItem.purchaseId,
                        note: note ||
                            `Opening stock reconciled from ${purchaseItem.purchaseId}`,
                        createdBy
                    }
                );
            }


            // -------------------------------------------------
            // STEP 8: COMMIT TRANSACTION
            // -------------------------------------------------
            await qr.commitTransaction();

        } catch (error) {

            await qr.rollbackTransaction();
            throw error;

        } finally {

            await qr.release();
        }
    }
}
