import { AppDataSource } from "../../../init";
import { RmsItemStockModel } from "../models/rms.itemstock.model";
import { RmsSerialEventModel } from "../models/rms.serial-event.model";
import { RmsSerialNumberModel } from "../models/rms.serial-number.model";
import { RmsPurchaseItemModel } from "../models/rms.purchase.item.model";

export class RmsSerialService {
    public async getReconciliationOptions(): Promise<any[]> {
        return AppDataSource.query(`
            SELECT i.id AS "itemId", i."itemName", i."itemModel",
                   COALESCE(st."onHandQuantity", 0) AS "onHandQuantity",
                   COUNT(sn.id) FILTER (WHERE sn.status IN ('IN_STOCK', 'RESERVED')) AS "taggedInStock",
                   GREATEST(COALESCE(st."onHandQuantity", 0) -
                       COUNT(sn.id) FILTER (WHERE sn.status IN ('IN_STOCK', 'RESERVED')), 0) AS "untaggedInStock"
            FROM public.rms_items i
            LEFT JOIN public.rms_item_stocks st ON st."itemId" = i.id
            LEFT JOIN public.rms_serial_numbers sn ON sn."itemId" = i.id
            GROUP BY i.id, i."itemName", i."itemModel", st."onHandQuantity"
            HAVING COALESCE(st."onHandQuantity", 0) >
                   COUNT(sn.id) FILTER (WHERE sn.status IN ('IN_STOCK', 'RESERVED'))
            ORDER BY i."itemName"
        `);
    }

    public async getPurchaseLines(itemId: number): Promise<any[]> {
        return AppDataSource.query(`
            SELECT pi.id AS "purchaseItemId", pi."purchaseId", p."purchaseNumber",
                   pi.quantity, pi."unitPrice",
                   COUNT(sn.id) AS "registeredSerialCount"
            FROM public.rms_purchase_items pi
            JOIN public.rms_purchases p ON p.id = pi."purchaseId"
            LEFT JOIN public.rms_serial_numbers sn ON sn."purchaseItemId" = pi.id
            WHERE pi."itemId" = $1
            GROUP BY pi.id, p."purchaseNumber"
            HAVING COUNT(sn.id) < pi.quantity
            ORDER BY p."createdAt" DESC, pi.id DESC
        `, [itemId]);
    }

    public async getAvailable(itemId: number): Promise<{ serialNumber: string }[]> {
        return AppDataSource.getRepository(RmsSerialNumberModel).find({
            where: { itemId, status: "IN_STOCK" },
            select: ["serialNumber"],
            order: { serialNumber: "ASC" }
        });
    }

    public async getHistory(serialNumber: string): Promise<any | null> {
        const [serial] = await AppDataSource.query(`
            SELECT s.*, i."itemName", i."itemModel", i."itemType"
            FROM public.rms_serial_numbers s
            JOIN public.rms_items i ON i.id = s."itemId"
            WHERE s."serialNumber" = $1
        `, [serialNumber]);
        if (!serial) return null;
        const events = await AppDataSource.query(`
            SELECT e.*,
                   CASE
                     WHEN e."referenceType" = 'PURCHASE' THEN p."purchaseNumber"
                     WHEN e."referenceType" = 'CHALLAN' THEN c."challanNumber"
                     WHEN e."referenceType" = 'INVOICE' THEN i."invoiceNumber"
                     WHEN e."referenceType" = 'RETURN' THEN CONCAT('Return against ', c."challanNumber")
                     ELSE NULL
                   END AS "referenceNumber"
            FROM public.rms_serial_events e
            LEFT JOIN public.rms_purchases p
              ON e."referenceType" = 'PURCHASE' AND p.id = e."referenceId"
            LEFT JOIN public.rms_challans c
              ON (e."referenceType" = 'CHALLAN' AND c.id = e."referenceId")
              OR (e."referenceType" = 'RETURN' AND c.id = e."referenceId")
            LEFT JOIN public.rms_invoices i
              ON e."referenceType" = 'INVOICE' AND i.id = e."referenceId"
            WHERE e."serialId" = $1
            ORDER BY e."createdAt" ASC, e.id ASC
        `, [serial.id]);
        return { ...serial, events };
    }

    public async returnSerials(serialNumbers: string[], note: string, createdBy: string): Promise<void> {
        const normalized = serialNumbers.map(value => value.trim()).filter(Boolean).sort();
        if (normalized.length !== serialNumbers.length || new Set(normalized).size !== normalized.length) {
            throw new Error("Serial numbers must be non-empty and unique");
        }

        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();
        try {
            for (const serialNumber of normalized) {
                const rows = await qr.query(
                    `SELECT * FROM public.rms_serial_numbers WHERE "serialNumber" = $1 FOR UPDATE`,
                    [serialNumber]
                );
                const serial = rows[0] as RmsSerialNumberModel | undefined;
                if (!serial || serial.status !== "DELIVERED") {
                    throw new Error(`Serial ${serialNumber} is not currently delivered`);
                }

                serial.status = "IN_STOCK";
                serial.customerName = null;
                await qr.manager.save(RmsSerialNumberModel, serial);

                let stock = await qr.manager.findOne(RmsItemStockModel, {
                    where: { itemId: serial.itemId },
                    lock: { mode: "pessimistic_write" }
                });
                if (!stock) {
                    stock = qr.manager.create(RmsItemStockModel, {
                        itemId: serial.itemId,
                        onHandQuantity: 0,
                        reservedQuantity: 0,
                        availableQuantity: 0
                    });
                }
                stock.onHandQuantity = Number(stock.onHandQuantity || 0) + 1;
                stock.availableQuantity = Number(stock.availableQuantity || 0) + 1;
                await qr.manager.save(stock);

                await qr.manager.save(RmsSerialEventModel, {
                    serialId: serial.id,
                    itemId: serial.itemId,
                    eventType: "RETURN",
                    referenceType: "RETURN",
                    referenceId: serial.challanId,
                    note: note || "Returned to sellable stock",
                    createdBy
                });
            }
            await qr.commitTransaction();
        } catch (error) {
            await qr.rollbackTransaction();
            throw error;
        } finally {
            await qr.release();
        }
        }

        public async reconcile(
            itemId: number,
            purchaseItemId: number,
            serialNumbers: string[],
            note: string,
            createdBy: string
        ): Promise<void> {
            const normalized = serialNumbers.map(value => value.trim()).filter(Boolean).sort();
            if (!Number.isInteger(itemId) || itemId <= 0 ||
                !Number.isInteger(purchaseItemId) || purchaseItemId <= 0 ||
                normalized.length === 0 || normalized.length !== serialNumbers.length ||
                new Set(normalized).size !== normalized.length) {
                throw new Error("Provide an item, purchase line, and unique non-empty serial numbers");
            }

            const qr = AppDataSource.createQueryRunner();
            await qr.connect();
            await qr.startTransaction();
            try {
                const purchaseItem = await qr.manager.findOne(RmsPurchaseItemModel, {
                    where: { id: purchaseItemId, itemId },
                    lock: { mode: "pessimistic_write" }
                });
                if (!purchaseItem) throw new Error("Purchase line does not belong to the selected item");

                const stock = await qr.manager.findOne(RmsItemStockModel, {
                    where: { itemId },
                    lock: { mode: "pessimistic_write" }
                });
                if (!stock) throw new Error("No quantity-only stock exists for this item");

                const tagged = await qr.manager.count(RmsSerialNumberModel, {
                    where: [
                        { itemId, status: "IN_STOCK" },
                        { itemId, status: "RESERVED" }
                    ]
                });
                const untagged = Number(stock.onHandQuantity || 0) - tagged;
                if (normalized.length > untagged) {
                    throw new Error(`Only ${Math.max(untagged, 0)} untagged on-hand units are available to reconcile`);
                }

                const registeredForPurchase = await qr.manager.count(RmsSerialNumberModel, {
                    where: { purchaseItemId }
                });
                const purchaseQuantity = Number(purchaseItem.quantity || 0);
                if (registeredForPurchase + normalized.length > purchaseQuantity) {
                    throw new Error(`Purchase line has only ${Math.max(purchaseQuantity - registeredForPurchase, 0)} unregistered units`);
                }

                const purchase = await qr.manager.query(
                    `SELECT "supplierName" FROM public.rms_purchases WHERE id = $1`,
                    [purchaseItem.purchaseId]
                );
                for (const serialNumber of normalized) {
                    const serial = await qr.manager.save(RmsSerialNumberModel, {
                        serialNumber,
                        itemId,
                        status: "IN_STOCK",
                        purchaseId: purchaseItem.purchaseId,
                        purchaseItemId,
                        supplierName: purchase[0]?.supplierName
                    });
                    await qr.manager.save(RmsSerialEventModel, {
                        serialId: serial.id,
                        itemId,
                        eventType: "OPENING_STOCK_RECONCILIATION",
                        referenceType: "PURCHASE",
                        referenceId: purchaseItem.purchaseId,
                        note: note || `Opening stock reconciled from ${purchaseItem.purchaseId}`,
                        createdBy
                    });
                }
                await qr.commitTransaction();
            } catch (error) {
                await qr.rollbackTransaction();
                throw error;
            } finally {
                await qr.release();
        }
    }
}
