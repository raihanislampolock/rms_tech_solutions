import { AppDataSource } from "../../../init";
import {
    IRmsInvoice,
    IRmsInvoiceItem,
    IRmsInvoiceRepository
} from "../interfaces/rms.invoice.interface";
import { RmsInvoiceModel } from "../models/rms.invoice.model";
import { RmsInvoiceItemModel } from "../models/rms.invoice.item.model";
import { RmsItemStockModel } from "../models/rms.itemstock.model";
import { DeepPartial, EntityManager } from "typeorm";
import { RmsSerialNumberModel } from "../models/rms.serial-number.model";
import { RmsSerialEventModel } from "../models/rms.serial-event.model";

const normalizeInvoiceSerialNumbers = (
    serialNumbers: unknown,
    quantity: number,
    itemId: number
): string[] => {
    const normalized = Array.isArray(serialNumbers)
        ? serialNumbers.map(value => String(value ?? "").trim()).filter(Boolean)
        : [];
    if (normalized.length !== quantity || new Set(normalized).size !== quantity) {
        throw new Error(`Item ${itemId} requires exactly ${quantity} unique serial numbers`);
    }
    return normalized;
};

const roundInvoiceCurrency = (amount: number): number => Number(amount.toFixed(2));

export class RmsInvoiceRepository implements IRmsInvoiceRepository {

    private invoiceRepo = AppDataSource.getRepository(RmsInvoiceModel);
    private itemRepo = AppDataSource.getRepository(RmsInvoiceItemModel);

    // ✅ CREATE (Parent + Items)
    public async create(
        data: Partial<IRmsInvoice>,
        _updateStock: boolean = false
    ): Promise<IRmsInvoice> {
        const qr = AppDataSource.createQueryRunner();

        await qr.connect();
        await qr.startTransaction();

        try {
            const vatEnabled = data.vatEnabled === true;
            const aitEnabled = data.aitEnabled === true;
            const subtotal = (data.items || []).reduce((sum, item) => {
                const gross = Number(item.quantity || 0) * Number(item.unitPrice || 0);
                const itemDiscount = Number(item.itemDiscountAmount || 0);
                return sum + roundInvoiceCurrency(Math.max(0, gross - itemDiscount));
            }, 0);
            const taxes = this.calculateTaxAmounts(subtotal, vatEnabled, aitEnabled);
            // ========================
            // 1. CREATE INVOICE HEADER
            // ========================
            const invoiceData: DeepPartial<RmsInvoiceModel> = {
                invoiceNumber: data.invoiceNumber!,
                quotationId: data.quotationId
                    ? Number(data.quotationId)
                    : undefined,
                challanId: data.challanId
                    ? Number(data.challanId)
                    : undefined,
                companyName: data.companyName!,
                companyEmail: data.companyEmail ?? undefined,
                notes: data.notes ?? undefined,
                invoiceStatus: data.invoiceStatus ?? 'pending',
                vatEnabled,
                aitEnabled,
                vatAmount: taxes.vatAmount,
                aitAmount: taxes.aitAmount,
                taxAmount: taxes.taxAmount,
                discountAmount: Number(data.discountAmount || 0),
                totalAmount: subtotal,

                createdBy: data.createdBy
            };

            const invoiceEntity = qr.manager.create(
                RmsInvoiceModel,
                invoiceData
            );

            const savedInvoice = await qr.manager.save(
                RmsInvoiceModel,
                invoiceEntity
            );

            // ========================
            // 2. HANDLE ITEMS + STOCK
            // ========================
            const savedItems: IRmsInvoiceItem[] = [];
            const submittedSerialNumbers = new Set<string>();

            if (data.items && data.items.length > 0) {
                for (const item of data.items) {
                    const qty = Number(item.quantity || 0);

                    // ========================
                    // VALIDATION
                    // ========================
                    if (!item.itemId) {
                        throw new Error("Item ID is required");
                    }

                    if (qty <= 0) {
                        throw new Error(
                            `Invalid quantity for item ${item.itemId}`
                        );
                    }
                    const serialNumbers = normalizeInvoiceSerialNumbers(
                        item.serialNumbers,
                        qty,
                        Number(item.itemId)
                    );
                    for (const serialNumber of serialNumbers) {
                        if (submittedSerialNumbers.has(serialNumber)) {
                            throw new Error(`Duplicate serial number in invoice: ${serialNumber}`);
                        }
                        submittedSerialNumbers.add(serialNumber);
                    }

                    // ========================
                    // CREATE INVOICE ITEM
                    // ========================
                    const warrantyRows = await qr.query(
                        `SELECT CASE
                                  WHEN $1::varchar IS NOT NULL THEN $1::varchar
                                  ELSE COALESCE(ci.warranty, i.warranty)
                                END AS warranty
                         FROM public.rms_items i
                         LEFT JOIN public.rms_challan_items ci
                           ON ci."itemId" = i.id AND ci."challanId" = $2
                         WHERE i.id = $3`,
                        [item.warranty ?? null, data.challanId || null, Number(item.itemId)]
                    );
                    const itemData: DeepPartial<RmsInvoiceItemModel> = {
                        invoiceId: savedInvoice.id,
                        itemId: Number(item.itemId),
                        quantity: qty,
                        unitPrice: Number(item.unitPrice || 0),
                        totalPrice: roundInvoiceCurrency(Math.max(
                            0,
                            qty * Number(item.unitPrice || 0) - Number(item.itemDiscountAmount || 0)
                        )),
                        warranty: warrantyRows[0]?.warranty || null,
                        itemDiscountAmount: Number(
                            item.itemDiscountAmount || 0
                        ),
                        notes: item.notes ?? undefined,
                        createdBy: data.createdBy
                    };

                    const itemEntity = qr.manager.create(
                        RmsInvoiceItemModel,
                        itemData
                    );

                    const savedItem = await qr.manager.save(
                        RmsInvoiceItemModel,
                        itemEntity
                    );

                    savedItems.push({
                        id: savedItem.id,
                        invoiceId: savedInvoice.id,
                        itemId: Number(item.itemId),
                        quantity: qty,
                        unitPrice: Number(item.unitPrice || 0),
                        totalPrice: Number(itemData.totalPrice || 0),
                        serialNumbers,
                        warranty: itemData.warranty || "",
                        itemDiscountAmount: Number(
                            item.itemDiscountAmount || 0
                        ),
                        notes: item.notes ?? undefined
                    });

                    if (String(data.invoiceStatus || "").toLowerCase() !== "cancelled") {
                        await this.linkInvoiceSerials(
                            qr.manager,
                            savedInvoice.id,
                            data.challanId ? Number(data.challanId) : undefined,
                            Number(item.itemId),
                            qty,
                            serialNumbers,
                            data.companyName || "",
                            data.createdBy
                        );
                    }
                }
            }

            // ========================
            // 3. COMMIT TRANSACTION
            // ========================
            await qr.commitTransaction();

            return {
                ...savedInvoice,
                items: savedItems
            } as IRmsInvoice;

        } catch (error) {
            // ========================
            // ROLLBACK
            // ========================
            await qr.rollbackTransaction();
            console.error("Create invoice failed:", error);
            throw error;
        } finally {
            // ========================
            // RELEASE QUERY RUNNER
            // ========================
            await qr.release();
        }
    }

    // ✅ GET ALL
    public async getAll(searchStr: string, page = 1, limit = 10) {
        const offset = (page - 1) * limit;
        const params: any[] = [];
        let whereSQL = "";

        if (searchStr) {
            whereSQL = `
                WHERE i."invoiceNumber" ILIKE $1
                OR i."companyName" ILIKE $1
            `;
            params.push(`%${searchStr}%`);
        }

        const query = `
            WITH paged_invoices AS (
                SELECT i.id
                FROM public.rms_invoices i
                ${whereSQL}
                ORDER BY i."createdAt" DESC
                LIMIT $${params.length + 1} OFFSET $${params.length + 2}
            )
            SELECT
                i.id,
                i."invoiceNumber",
                i."challanId",
                i."companyName",
                i."companyEmail",
                i."invoiceStatus",
                i.notes as "invoiceNotes",
                ii."itemId",
                ii."quantity" as "deliveredQuantity",
                ii."unitPrice",
                ii."totalPrice",
                ii."itemDiscountAmount",
                COALESCE(ii.warranty, it.warranty) AS warranty,
                i."discountAmount",
                i."taxAmount",
                i."vatEnabled",
                i."aitEnabled",
                i."vatAmount",
                i."aitAmount",
                ARRAY(
                    SELECT s."serialNumber"
                    FROM public.rms_serial_numbers s
                    WHERE s."invoiceId" = i.id
                      AND s."itemId" = ii."itemId"
                    ORDER BY s."serialNumber"
                ) AS "serialNumbers",
                (
                    SUM(ii."totalPrice") OVER (PARTITION BY i.id)
                    - COALESCE(i."discountAmount", 0)
                    + COALESCE(i."taxAmount", 0)
                ) AS "grandTotal",
                ii.notes as "itemNotes",
                it."itemName",
                it."itemType",
                it."itemModel",
                it."itemConfigurations",
                i."createdAt",
                i."updatedAt",
                u.username,
                u."empId" as "createdBy",
                u2."empId" as "updatedBy"
            FROM paged_invoices pi
            LEFT JOIN public.rms_invoices i ON i.id = pi.id
            LEFT JOIN public.rms_invoice_items ii ON i.id = ii."invoiceId"
            LEFT JOIN public.rms_items it ON ii."itemId" = it.id
            LEFT JOIN public.users u ON i."createdBy" = u."userId"
            LEFT JOIN public.users u2 ON i."updatedBy" = u2."userId"
            GROUP BY
                i.id,
                i."invoiceNumber",
                i."companyName",
                i."companyEmail",
                i."invoiceStatus",
                i.notes,
                i."discountAmount",
                i."taxAmount",
                i."vatEnabled",
                i."aitEnabled",
                i."vatAmount",
                i."aitAmount",
                i."createdAt",
                i."updatedAt",
                ii."itemId",
                ii."quantity",
                ii."unitPrice",
                ii."totalPrice",
                ii."itemDiscountAmount",
                ii.notes,
                ii.warranty,
                it."itemName",
                it."itemType",
                it."itemModel",
                it."itemConfigurations",
                it.warranty,
                u.username,
                u."empId",
                u2."empId"
            ORDER BY i."createdAt" DESC
        `;

        params.push(limit, offset);

        const data = await AppDataSource.query(query, params);

        // Total count
        const countQuery = `
            SELECT COUNT(*) as total
            FROM public.rms_invoices i
            ${whereSQL.replace('$1', '$' + (params.length + 1))}
        `;

        const countParams = params.slice(0, -2);
        if (searchStr) countParams.push(`%${searchStr}%`);

        const countResult = await AppDataSource.query(countQuery, countParams);
        const total = parseInt(countResult[0].total, 10);
        const totalPages = Math.ceil(total / limit);

        return {
            data,
            total,
            totalPages,
            currentPage: page
        };
    }

    // ✅ EDIT
    public async edit(id: number): Promise<IRmsInvoice | null> {

        const query = `
            SELECT
                i.id,
                i."invoiceNumber",
                i."companyName",
                i."companyEmail",
                i."invoiceStatus",
                i.notes as "invoiceNotes",
                i."taxAmount",
                i."vatEnabled",
                i."aitEnabled",
                i."vatAmount",
                i."aitAmount",
                i."discountAmount",
                i."challanId",
                ii."itemId",
                ii."quantity",
                ii."unitPrice",
                ii."totalPrice",
                ii."itemDiscountAmount",
                COALESCE(ii.warranty, it.warranty) AS warranty,
                ARRAY(
                    SELECT s."serialNumber"
                    FROM public.rms_serial_numbers s
                    WHERE s."invoiceId" = i.id
                      AND s."itemId" = ii."itemId"
                    ORDER BY s."serialNumber"
                ) AS "serialNumbers",
                ii.notes as "itemNotes",
                it."itemName",
                it."itemType",
                it."itemModel",
                it."itemConfigurations",
                i."createdAt",
                i."updatedAt",
                u.username,
                u."empId" as "createdBy",
                u2."empId" as "updatedBy"
            FROM public.rms_invoices i
            LEFT JOIN public.rms_invoice_items ii ON i.id = ii."invoiceId"
            LEFT JOIN public.rms_items it ON ii."itemId" = it.id
            LEFT JOIN public.users u ON i."createdBy" = u."userId"
            LEFT JOIN public.users u2 ON i."updatedBy" = u2."userId"
            WHERE i.id = $1
        `;

        const result = await AppDataSource.query(query, [id]);

        if (!result.length) return null;

        const invoice: any = {
            id: result[0].id,
            invoiceNumber: result[0].invoiceNumber,
            challanId: result[0].challanId,
            companyName: result[0].companyName,
            companyEmail: result[0].companyEmail,
            invoiceStatus: result[0].invoiceStatus,
            invoiceNotes: result[0].invoiceNotes,
            taxAmount: result[0].taxAmount,
            vatEnabled: result[0].vatEnabled,
            aitEnabled: result[0].aitEnabled,
            vatAmount: result[0].vatAmount,
            aitAmount: result[0].aitAmount,
            discountAmount: result[0].discountAmount,
            createdAt: result[0].createdAt,
            updatedAt: result[0].updatedAt,
            username: result[0].username,
            createdBy: result[0].createdBy,
            updatedBy: result[0].updatedBy,
            items: []
        };

        for (const row of result) {
            if (row.itemId) {
                invoice.items.push({
                    itemId: row.itemId,
                    itemName: row.itemName,
                    itemType: row.itemType,
                    itemModel: row.itemModel,
                    itemConfigurations: row.itemConfigurations,
                    warranty: row.warranty || "",
                    quantity: row.quantity,
                    unitPrice: row.unitPrice,
                    totalPrice: row.totalPrice,
                    itemDiscountAmount: row.itemDiscountAmount,
                    serialNumbers: row.serialNumbers || [],
                    itemDiscountPercent: row.itemDiscountPercent,
                    itemNotes: row.itemNotes
                });
            }
        }

        return invoice;
    }

    // ✅ UPDATE
    public async update(
        id: number,
        data: Partial<IRmsInvoice>,
        items: IRmsInvoiceItem[]
    ): Promise<any> {
        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {
            const invoiceRows = await qr.query(
                `SELECT id FROM public.rms_invoices WHERE id = $1 FOR UPDATE`,
                [id]
            );
            if (!invoiceRows.length) {
                throw new Error("Invoice not found");
            }
            const previousSerialItems = await qr.query(`
                SELECT DISTINCT "itemId"
                FROM public.rms_serial_numbers
                WHERE "invoiceId" = $1
            `, [id]);
            const stockItemIds = Array.from(new Set([
                ...previousSerialItems.map((row: { itemId: number }) => Number(row.itemId)),
                ...items.map(item => Number(item.itemId))
            ])).filter(itemId => itemId > 0).sort((a, b) => a - b);
            if (stockItemIds.length) {
                await qr.query(`
                    SELECT "itemId"
                    FROM public.rms_item_stocks
                    WHERE "itemId" = ANY($1::int[])
                    ORDER BY "itemId"
                    FOR UPDATE
                `, [stockItemIds]);
            }
            const previousSerials = await qr.query(`
                SELECT *
                FROM public.rms_serial_numbers
                WHERE "invoiceId" = $1
                ORDER BY "itemId", id
                FOR UPDATE
            `, [id]) as RmsSerialNumberModel[];
            const releasedDirectSerials = new Map<number, number>();
            for (const serial of previousSerials) {
                const wasDirectStockOut = serial.status === "DELIVERED" && !serial.challanId;
                serial.invoiceId = null;
                if (wasDirectStockOut) {
                    serial.status = "IN_STOCK";
                    serial.customerName = null;
                    releasedDirectSerials.set(
                        serial.itemId,
                        (releasedDirectSerials.get(serial.itemId) || 0) + 1
                    );
                }
                await qr.manager.save(RmsSerialNumberModel, serial);
                await qr.manager.save(RmsSerialEventModel, {
                    serialId: serial.id,
                    itemId: serial.itemId,
                    eventType: wasDirectStockOut
                        ? "INVOICE_STOCK_RELEASED"
                        : String(data.invoiceStatus || "").toLowerCase() === "cancelled"
                            ? "INVOICE_CANCELLED"
                            : "INVOICE_REVISED",
                    referenceType: "INVOICE",
                    referenceId: id,
                    note: wasDirectStockOut
                        ? "Invoice revised or cancelled; serial returned to stock"
                        : String(data.invoiceStatus || "").toLowerCase() === "cancelled"
                            ? "Invoice cancelled; serial remains delivered"
                            : "Invoice serial assignment revised",
                    createdBy: data.updatedBy
                });
            }
            for (const [itemId, quantity] of releasedDirectSerials) {
                const stock = await qr.manager.findOne(RmsItemStockModel, {
                    where: { itemId },
                    lock: { mode: "pessimistic_write" },
                    loadEagerRelations: false
                });
                if (!stock) {
                    throw new Error(`Stock not found for item ${itemId} while releasing invoice serials`);
                }
                stock.onHandQuantity = Number(stock.onHandQuantity || 0) + quantity;
                stock.availableQuantity = Number(stock.availableQuantity || 0) + quantity;
                await qr.manager.save(RmsItemStockModel, stock);
            }

            // Calculate totals and preserve line discounts
            let totalAmount = 0;
            const vatEnabled = data.vatEnabled === true;
            const aitEnabled = data.aitEnabled === true;
            const submittedSerialNumbers = new Set<string>();

            items.forEach(item => {
                const quantity = Number(item.quantity || 0);
                const unitPrice = Number(item.unitPrice || 0);
                const itemDiscountAmount = Number(item.itemDiscountAmount || 0);

                item.totalPrice = roundInvoiceCurrency(
                    Math.max(0, quantity * unitPrice - itemDiscountAmount)
                );

                totalAmount += item.totalPrice;
                const serialNumbers = normalizeInvoiceSerialNumbers(
                    item.serialNumbers,
                    quantity,
                    Number(item.itemId)
                );
                for (const serialNumber of serialNumbers) {
                    if (submittedSerialNumbers.has(serialNumber)) {
                        throw new Error(`Duplicate serial number in invoice: ${serialNumber}`);
                    }
                    submittedSerialNumbers.add(serialNumber);
                }
            });
            const taxes = this.calculateTaxAmounts(totalAmount, vatEnabled, aitEnabled);

            // Update invoice
            await qr.manager.update(RmsInvoiceModel, id, {
                invoiceNumber: data.invoiceNumber,
                quotationId: data.quotationId,
                challanId: data.challanId,
                companyName: data.companyName,
                companyEmail: data.companyEmail,
                notes: data.notes,
                invoiceStatus: data.invoiceStatus,
                totalAmount,
                vatEnabled,
                aitEnabled,
                vatAmount: taxes.vatAmount,
                aitAmount: taxes.aitAmount,
                taxAmount: taxes.taxAmount,
                discountAmount: data.discountAmount ?? 0,
                updatedBy: data.updatedBy
            });

            // Delete existing items
            await qr.manager.delete(RmsInvoiceItemModel, { invoiceId: id });

            // Add new items
            for (const item of items) {
                const warrantyRows = await qr.query(
                    `SELECT CASE
                              WHEN $1::varchar IS NOT NULL THEN $1::varchar
                              ELSE COALESCE(ci.warranty, i.warranty)
                            END AS warranty
                     FROM public.rms_items i
                     LEFT JOIN public.rms_challan_items ci
                       ON ci."itemId" = i.id AND ci."challanId" = $2
                     WHERE i.id = $3`,
                    [item.warranty ?? null, data.challanId || null, Number(item.itemId)]
                );
                const entity = qr.manager.create(RmsInvoiceItemModel, {
                    invoiceId: id,
                    itemId: item.itemId,
                    quantity: item.quantity ?? 0,
                    unitPrice: item.unitPrice ?? 0,
                    totalPrice: item.totalPrice ?? 0,
                    warranty: warrantyRows[0]?.warranty || null,
                    itemDiscountAmount: Number(item.itemDiscountAmount || 0),
                    notes: item.notes ?? undefined,
                    createdBy: data.updatedBy
                });

                await qr.manager.save(entity);
                if (String(data.invoiceStatus || "").toLowerCase() !== "cancelled") {
                    await this.linkInvoiceSerials(
                        qr.manager,
                        id,
                        data.challanId ? Number(data.challanId) : undefined,
                        Number(item.itemId),
                        Number(item.quantity || 0),
                        item.serialNumbers || [],
                        data.companyName || "",
                        data.updatedBy,
                        "INVOICE_UPDATED"
                    );
                }
            }

            await qr.commitTransaction();

            return true;

        } catch (error) {
            await qr.rollbackTransaction();
            console.error("Update invoice failed:", error);
            throw error;
        } finally {
            await qr.release();
        }
    }


    // ✅ GET DATA BY QUOTATION ID
    public async getAvailableSerialNumbers(
        itemId: number,
        companyName: string,
        challanId?: number,
        invoiceId?: number
    ): Promise<string[]> {
        const rows = await AppDataSource.query(`
            SELECT s."serialNumber"
            FROM public.rms_serial_numbers s
            WHERE s."itemId" = $1
              AND (
                    ($3::int IS NOT NULL
                        AND s.status = 'DELIVERED'
                        AND s."challanId" = $3
                        AND s."customerName" = $2)
                    OR
                    ($3::int IS NULL
                        AND (
                            s.status = 'IN_STOCK'
                            OR (s.status = 'DELIVERED' AND s."customerName" = $2)
                        ))
              )
              AND (s."invoiceId" IS NULL OR s."invoiceId" = $4)
            ORDER BY s."serialNumber"
        `, [itemId, companyName, challanId || null, invoiceId || null]);
        return rows.map((row: { serialNumber: string }) => row.serialNumber);
    }

    public async getDataByQuotationId(refNumber: string): Promise<any> {
        const query = `
            SELECT
                q.id,
                q."refNumber",
                q."companyName",
                q."companyEmail",
                q.subject,
                q.discriptions,
                qi."itemId",
                qi.quarterly,
                qi."rmsPrice",
                i."itemName",
                i."itemPrice",
                i."itemModel",
                i."itemType",
                i."itemConfigurations",
                COALESCE(qi.warranty, i.warranty) AS warranty,
                COALESCE(ris."availableQuantity", 0) AS "availableStock"
            FROM public.rms_quotation q
            JOIN public.rms_quotation_items qi
                ON q.id = qi."quotationId"
            JOIN public.rms_items i
                ON qi."itemId" = i.id
            LEFT JOIN public.rms_item_stocks ris
                ON i.id = ris."itemId"
            WHERE q.id::text = $1
               OR q."refNumber" = $1
        `;

        return await AppDataSource.query(query, [refNumber]);
    }

    // ✅ GET DATA BY CHALLAN ID
    public async getDataByChallanNumber(challanNumber: string): Promise<any> {
        const query = `
            select
                c.id,
                c."challanNumber",
                c."companyName",
                c."companyEmail",
                c."challanStatus",
                c."quotationId",
                ci."itemId",
                ci."deliveredQuantity",
                i."itemName",
                i."itemPrice",
                i."itemModel",
                i."itemType",
                i."itemConfigurations",
                COALESCE(ci.warranty, i.warranty) AS warranty,
                COALESCE(rs."availableQuantity", 0) AS "availableStock",
                ARRAY(
                    SELECT s."serialNumber"
                    FROM public.rms_serial_numbers s
                    WHERE s."challanId" = c.id
                      AND s."itemId" = ci."itemId"
                      AND s.status = 'DELIVERED'
                      AND s."invoiceId" IS NULL
                    ORDER BY s."serialNumber"
                ) AS "serialNumbers"
                from public.rms_challans c
                left join public.rms_challan_items ci on c.id = ci."challanId"
                left join public.rms_items i on ci."itemId" = i.id
                left join public.rms_item_stocks rs on i.id = rs."itemId"
            WHERE c."challanNumber" = $1
              AND LOWER(c."challanStatus") = 'delivered'
        `;

        return await AppDataSource.query(query, [challanNumber]);
    }

    private async linkInvoiceSerials(
        manager: EntityManager,
        invoiceId: number,
        challanId: number | undefined,
        itemId: number,
        quantity: number,
        serialNumbers: string[],
        customerName: string,
        createdBy?: string,
        eventType = "INVOICE_ISSUED"
    ): Promise<void> {
        const normalized = normalizeInvoiceSerialNumbers(serialNumbers, quantity, itemId);
        const stock = challanId
            ? null
            : await manager.findOne(RmsItemStockModel, {
                where: { itemId },
                lock: { mode: "pessimistic_write" },
                loadEagerRelations: false
            });
        const serials = await manager.query(
            `SELECT * FROM public.rms_serial_numbers
             WHERE "serialNumber" = ANY($1::varchar[])
               AND "itemId" = $2
               AND ("invoiceId" IS NULL OR "invoiceId" = $3)
               AND (
                    ($5::int IS NOT NULL
                        AND status = 'DELIVERED'
                        AND "challanId" = $5
                        AND "customerName" = $4)
                    OR
                    ($5::int IS NULL
                        AND (
                            status = 'IN_STOCK'
                            OR (status = 'DELIVERED' AND "customerName" = $4)
                        ))
               )
             ORDER BY id
             FOR UPDATE`,
            [normalized, itemId, invoiceId, customerName, challanId || null]
        );
        if (serials.length !== quantity) {
            throw new Error(`Selected serial numbers are not available for item ${itemId} and this customer`);
        }
        const stockOutCount = serials.filter(
            (serial: RmsSerialNumberModel) => serial.status === "IN_STOCK"
        ).length;
        if (stockOutCount > 0) {
            if (!stock ||
                Number(stock.availableQuantity || 0) < stockOutCount ||
                Number(stock.onHandQuantity || 0) < stockOutCount) {
                throw new Error(`Not enough stock to invoice the selected serial numbers for item ${itemId}`);
            }
            stock.availableQuantity = Number(stock.availableQuantity || 0) - stockOutCount;
            stock.onHandQuantity = Number(stock.onHandQuantity || 0) - stockOutCount;
            await manager.save(RmsItemStockModel, stock);
        }
        for (const serialRow of serials) {
            const serial = serialRow as RmsSerialNumberModel;
            const wasInStock = serial.status === "IN_STOCK";
            serial.invoiceId = invoiceId;
            serial.customerName = customerName;
            if (wasInStock) {
                serial.status = "DELIVERED";
                serial.challanId = null;
            }
            await manager.save(RmsSerialNumberModel, serial);
            await manager.save(RmsSerialEventModel, {
                serialId: serial.id,
                itemId: serial.itemId,
                eventType: wasInStock ? "INVOICE_STOCK_OUT" : eventType,
                referenceType: "INVOICE",
                referenceId: invoiceId,
                note: wasInStock
                    ? `Direct invoice stock out to ${customerName || "customer"}`
                    : `Invoiced to ${customerName || "customer"}`,
                createdBy
            });
        }
    }

    private calculateTaxAmounts(
        subtotal: number,
        vatEnabled: boolean,
        aitEnabled: boolean
    ): { vatAmount: number; aitAmount: number; taxAmount: number } {
        const vatAmount = vatEnabled ? roundInvoiceCurrency(subtotal * 0.10) : 0;
        const aitAmount = aitEnabled ? roundInvoiceCurrency(subtotal * 0.05) : 0;
        return {
            vatAmount,
            aitAmount,
            taxAmount: roundInvoiceCurrency(vatAmount + aitAmount)
        };
    }
}