import { AppDataSource } from "../../../init";
import {
    IRmsChallan,
    IRmsChallanItem,
    IRmsChallanRepository
} from "../interfaces/rms.challan.interface";
import { RmsChallanModel } from "../models/rms.challan.model";
import { RmsChallanItemModel } from "../models/rms.challan.item.model";
import { RmsItemStockModel } from "../models/rms.itemstock.model";
import { RmsSerialNumberModel } from "../models/rms.serial-number.model";
import { RmsSerialEventModel } from "../models/rms.serial-event.model";
import { DeepPartial } from "typeorm";

export class RmsChallanRepository implements IRmsChallanRepository {

    private challanRepo = AppDataSource.getRepository(RmsChallanModel);
    private itemRepo = AppDataSource.getRepository(RmsChallanItemModel);

    // ✅ CREATE (Parent + Items)
    public async create(data: Partial<IRmsChallan>): Promise<IRmsChallan> {

        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {
            const challanStatus = String(data.challanStatus || "pending").toLowerCase();
            if (challanStatus !== "pending" && challanStatus !== "delivered") {
                throw new Error("A new challan must be pending or delivered");
            }
            if (!data.items || data.items.length === 0) {
                throw new Error("At least one serial-tracked item is required");
            }
            // ========================
            // 1. CREATE CHALLAN
            // ========================
            const challanData: DeepPartial<RmsChallanModel> = {
                challanNumber: data.challanNumber!,
                quotationId: data.quotationId ? Number(data.quotationId) : undefined,
                companyName: data.companyName!,
                companyEmail: data.companyEmail ?? undefined,
                notes: data.notes ?? undefined,
                challanStatus,
                createdBy: data.createdBy,
            };

            const challan = qr.manager.create(RmsChallanModel, challanData);
            const savedChallan = await qr.manager.save(challan);

            // ========================
            // 2. HANDLE ITEMS + STOCK
            // ========================
            const stockRepo = qr.manager.getRepository(RmsItemStockModel);
            const savedItems: IRmsChallanItem[] = [];
            const submittedSerials = new Set<string>();

            if (data.items && data.items.length > 0) {

                for (const item of data.items) {

                    const qty = Number(item.deliveredQuantity || 0);
                    const itemId = Number(item.itemId);

                    // 🔒 VALIDATION
                    if (!Number.isInteger(itemId) || itemId <= 0) {
                        throw new Error("Item ID is required");
                    }

                    if (qty <= 0) {
                        throw new Error(`Invalid quantity for item ${item.itemId}`);
                    }
                    const serialNumbers = Array.isArray(item.serialNumbers)
                        ? item.serialNumbers.map(value => String(value).trim()).filter(Boolean)
                        : [];
                    if (serialNumbers.length !== qty || new Set(serialNumbers).size !== qty) {
                        throw new Error(`Item ${item.itemId} requires exactly ${qty} unique serial numbers`);
                    }

                    // ========================
                    // STOCK CHECK
                    // ========================
                    const stock = await stockRepo.findOne({
                        where: { itemId },
                        lock: { mode: "pessimistic_write" },
                        loadEagerRelations: false
                    });

                    if (!stock) {
                        throw new Error(`Stock not found for item ${item.itemId}`);
                    }

                    if (Number(stock.availableQuantity || 0) < qty) {
                        throw new Error(`Not enough stock for item ${item.itemId}`);
                    }

                    for (const serialNumber of serialNumbers) {
                        if (submittedSerials.has(serialNumber)) {
                            throw new Error(`Duplicate serial number in challan: ${serialNumber}`);
                        }
                        submittedSerials.add(serialNumber);
                        const serialRows = await qr.query(
                            `SELECT * FROM public.rms_serial_numbers WHERE "serialNumber" = $1 AND "itemId" = $2 FOR UPDATE`,
                            [serialNumber, itemId]
                        );
                        const serial = serialRows[0] as RmsSerialNumberModel | undefined;
                        if (!serial || serial.status !== "IN_STOCK") {
                            throw new Error(`Serial ${serialNumber} is not available in stock for item ${item.itemId}`);
                        }
                        serial.status = challanStatus === "delivered" ? "DELIVERED" : "RESERVED";
                        serial.invoiceId = null;
                        serial.challanId = savedChallan.id;
                        serial.customerName = data.companyName;
                        await qr.manager.save(RmsSerialNumberModel, serial);
                        await qr.manager.save(RmsSerialEventModel, {
                            serialId: serial.id,
                            itemId: serial.itemId,
                            eventType: challanStatus === "delivered" ? "CHALLAN_DELIVERED" : "CHALLAN_RESERVED",
                            referenceType: "CHALLAN",
                            referenceId: savedChallan.id,
                            note: challanStatus === "delivered"
                                ? `Delivered to ${data.companyName}`
                                : `Reserved for delivery to ${data.companyName}`,
                            createdBy: data.createdBy
                        });
                    }

                    // ========================
                    // SAVE ITEM
                    // ========================
                    const itemData: DeepPartial<RmsChallanItemModel> = {
                        challanId: savedChallan.id,
                        itemId,
                        deliveredQuantity: qty,
                        warranty: item.warranty !== undefined && item.warranty !== null
                            ? item.warranty.trim()
                            : (await qr.query(
                                `SELECT warranty FROM public.rms_items WHERE id = $1`,
                                [itemId]
                            ))[0]?.warranty || null,
                        notes: item.notes,
                        createdBy: data.createdBy
                    };

                    const entity = qr.manager.create(RmsChallanItemModel, itemData);
                    const savedItem = await qr.manager.save(entity);

                    savedItems.push({
                        id: savedItem.id,
                        challanId: savedChallan.id,
                        itemId,
                        deliveredQuantity: qty,
                        serialNumbers,
                        notes: item.notes ?? undefined
                    });

                    // ========================
                    // STOCK OUT
                    // ========================
                    if (challanStatus === "delivered") {
                        stock.onHandQuantity = Number(stock.onHandQuantity || 0) - qty;
                        stock.availableQuantity = Number(stock.availableQuantity || 0) - qty;
                    } else {
                        stock.reservedQuantity = Number(stock.reservedQuantity || 0) + qty;
                        stock.availableQuantity = Number(stock.availableQuantity || 0) - qty;
                    }

                    await stockRepo.save(stock);
                }
            }

            // ========================
            // COMMIT
            // ========================
            await qr.commitTransaction();

            return {
                ...savedChallan,
                items: savedItems
            };

        } catch (error) {
            await qr.rollbackTransaction();
            console.error("Create challan failed:", error);
            throw error;
        } finally {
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
                WHERE c."challanNumber" ILIKE $1
                OR c."companyName" ILIKE $1
            `;
            params.push(`%${searchStr}%`);
        }

        const query = `
            SELECT
                c.id,
                c."challanNumber",
                c."quotationId",
                c."companyName",
                c."companyEmail",
                c.notes as "challanNotes",
                ci.notes as "itemNotes",
                ci."itemId",
                COALESCE(ci.warranty, i.warranty) AS warranty,
                ARRAY(
                    SELECT s."serialNumber"
                    FROM public.rms_serial_numbers s
                    WHERE s."itemId" = ci."itemId"
                      AND (
                        s."challanId" = c.id
                        OR EXISTS (
                            SELECT 1
                            FROM public.rms_serial_events e
                            WHERE e."serialId" = s.id
                              AND e."referenceType" = 'CHALLAN'
                              AND e."referenceId" = c.id
                        )
                      )
                    ORDER BY s."serialNumber"
                ) AS "serialNumbers",
                c."challanStatus",
                i."itemName",
                i."itemPrice",
                i."itemConfigurations",
                i."itemType",
                i."manufactureOrigin",
                i."itemModel",
                i.files,
                ris."availableQuantity" as "availableStock",
                ci."deliveredQuantity",
                u."empId" as "createdBy",
                u.username,
                u2."empId" as "updatedBy",
                c."created_at",
                c."updated_at"
            FROM public.rms_challans c
            LEFT JOIN public.rms_challan_items ci ON c.id = ci."challanId"
            LEFT JOIN public.rms_items i ON ci."itemId" = i.id
            LEFT JOIN public.users u on c."createdBy" = u."userId"
            LEFT JOIN public.users u2 on c."updatedBy" = u2."userId"
            LEFT JOIN public.rms_item_stocks ris on ci."itemId" = ris."itemId"
            ${whereSQL}
            ORDER BY c."created_at" DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `;

        params.push(limit, offset);

        const data = await AppDataSource.query(query, params);

        // Total count
        const countQuery = `
            SELECT COUNT(*) as total
            FROM public.rms_challans c
            ${whereSQL.replace('$1', '$' + (params.length + 1))}
        `;

        const countParams = params.slice(0, -2); // Remove limit and offset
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
    public async edit(id: number): Promise<any> {
        const query = `
            SELECT
                c.id,
                c."challanNumber",
                c."quotationId",
                c."companyName",
                c."companyEmail",
                c.notes as "challanNotes",
                ci.notes as "itemNotes",
                ci."itemId",
                COALESCE(ci.warranty, i.warranty) AS warranty,
                ARRAY(
                    SELECT s."serialNumber"
                    FROM public.rms_serial_numbers s
                    WHERE s."itemId" = ci."itemId"
                      AND (
                        s."challanId" = c.id
                        OR EXISTS (
                            SELECT 1
                            FROM public.rms_serial_events e
                            WHERE e."serialId" = s.id
                              AND e."referenceType" = 'CHALLAN'
                              AND e."referenceId" = c.id
                        )
                      )
                    ORDER BY s."serialNumber"
                ) AS "serialNumbers",
                c."challanStatus",
                i."itemName",
                i."itemPrice",
                i."itemConfigurations",
                i."itemType",
                i."manufactureOrigin",
                i."itemModel",
                i.files,
                ris."availableQuantity" as "availableStock",
                ci."deliveredQuantity",
                u."empId" as "createdBy",
                u.username,
                u2."empId" as "updatedBy",
                c."created_at",
                c."updated_at"
            FROM public.rms_challans c
            LEFT JOIN public.rms_challan_items ci ON c.id = ci."challanId"
            LEFT JOIN public.rms_items i ON ci."itemId" = i.id
            LEFT JOIN public.users u on c."createdBy" = u."userId"
            LEFT JOIN public.users u2 on c."updatedBy" = u2."userId"
            LEFT JOIN public.rms_item_stocks ris on ci."itemId" = ris."itemId"
            WHERE c.id = $1
        `;

        const rows = await AppDataSource.query(query, [id]);

        if (!rows.length) return null;

        // ✅ GROUP DATA
        const challan = {
            id: rows[0].id,
            challanNumber: rows[0].challanNumber,
            companyName: rows[0].companyName,
            companyEmail: rows[0].companyEmail,
            notes: rows[0].challanNotes,
            username: rows[0].username,
            challanStatus: rows[0].challanStatus,
            items: rows.map((r: any) => ({
                itemId: r.itemId,
                itemName: r.itemName,
                itemType: r.itemType,
                itemModel: r.itemModel,
                manufactureOrigin: r.manufactureOrigin,
                warranty: r.warranty || "",
                availableStock: Number(r.availableStock || 0),
                itemConfigurations: r.itemConfigurations,
                notes: r.itemNotes || '',
                deliveredQuantity: r.deliveredQuantity,
                serialNumbers: r.serialNumbers || []
            }))
        };

        return challan;
    }

    // ✅ UPDATE
    public async update(
        id: number,
        data: Partial<IRmsChallan>,
        items: IRmsChallanItem[]
    ): Promise<any> {
        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {
            const existingItems = await qr.manager.find(RmsChallanItemModel, {
                where: { challanId: id }
            });
            const currentSerials = await qr.query(`
                SELECT s.*
                FROM public.rms_serial_numbers s
                WHERE s."challanId" = $1
                   OR EXISTS (
                        SELECT 1
                        FROM public.rms_serial_events e
                        WHERE e."serialId" = s.id
                          AND e."referenceType" = 'CHALLAN'
                          AND e."referenceId" = $1
                   )
                FOR UPDATE OF s
            `, [id]) as RmsSerialNumberModel[];
            const existingChallan = await qr.manager.findOne(RmsChallanModel, { where: { id } });
            if (!existingChallan) throw new Error("Challan not found");
            const challanEvents = await qr.manager.find(RmsSerialEventModel, {
                where: { referenceType: "CHALLAN", referenceId: id }
            });
            if (challanEvents.length && existingChallan.companyName !== data.companyName) {
                throw new Error("Customer cannot be changed after serial numbers have been assigned to a challan");
            }
            if (existingItems.length !== items.length || existingItems.some(existing => {
                const submitted = items.find(item => Number(item.itemId) === existing.itemId);
                if (!submitted || Number(submitted.deliveredQuantity) !== Number(existing.deliveredQuantity)) return true;
                const existingSerialNumbers = currentSerials
                    .filter(serial => serial.itemId === existing.itemId)
                    .map(serial => serial.serialNumber).sort();
                const submittedSerialNumbers = (submitted.serialNumbers || []).map(value => String(value).trim()).sort();
                return existingSerialNumbers.join("\n") !== submittedSerialNumbers.join("\n");
            })) {
                throw new Error("Challan item lines cannot be changed after creation; create a new challan for a corrected dispatch");
            }

            const previousStatus = String(existingChallan.challanStatus || "pending").toLowerCase();
            const requestedStatus = String(data.challanStatus || previousStatus).toLowerCase();
            let nextStatus: RmsChallanModel["challanStatus"];
            if (requestedStatus === "pending" || requestedStatus === "delivered" || requestedStatus === "cancelled") {
                nextStatus = requestedStatus;
            } else {
                throw new Error("Invalid challan status");
            }
            if (previousStatus !== nextStatus) {
                if (previousStatus !== "pending" || !["delivered", "cancelled"].includes(nextStatus)) {
                    throw new Error("A delivered or cancelled challan cannot change status; use the serial return workflow for delivered units");
                }
                if (currentSerials.length === 0) {
                    throw new Error("Quantity-only challans cannot transition until their serials are reconciled");
                }

                const quantitiesByItem = new Map<number, number>();
                for (const item of existingItems) {
                    quantitiesByItem.set(
                        item.itemId,
                        (quantitiesByItem.get(item.itemId) || 0) + Number(item.deliveredQuantity || 0)
                    );
                }
                for (const [itemId, quantity] of quantitiesByItem) {
                    const serials = currentSerials.filter(serial => serial.itemId === itemId);
                    if (serials.length !== quantity || serials.some(serial => serial.status !== "RESERVED")) {
                        throw new Error(`Pending challan serial allocation is inconsistent for item ${itemId}`);
                    }
                    const stock = await qr.manager.findOne(RmsItemStockModel, {
                        where: { itemId },
                        lock: { mode: "pessimistic_write" },
                        loadEagerRelations: false
                    });
                    if (!stock) throw new Error(`Stock not found for item ${itemId}`);
                    if (nextStatus === "delivered") {
                        stock.onHandQuantity = Number(stock.onHandQuantity || 0) - quantity;
                        stock.reservedQuantity = Number(stock.reservedQuantity || 0) - quantity;
                        for (const serial of serials) {
                            serial.status = "DELIVERED";
                            await qr.manager.save(RmsSerialNumberModel, serial);
                            await qr.manager.save(RmsSerialEventModel, {
                                serialId: serial.id,
                                itemId,
                                eventType: "CHALLAN_DELIVERED",
                                referenceType: "CHALLAN",
                                referenceId: id,
                                note: `Delivered to ${existingChallan.companyName}`,
                                createdBy: data.updatedBy
                            });
                        }
                    } else {
                        stock.availableQuantity = Number(stock.availableQuantity || 0) + quantity;
                        stock.reservedQuantity = Number(stock.reservedQuantity || 0) - quantity;
                        for (const serial of serials) {
                            serial.status = "IN_STOCK";
                            serial.challanId = null;
                            serial.customerName = null;
                            await qr.manager.save(RmsSerialNumberModel, serial);
                            await qr.manager.save(RmsSerialEventModel, {
                                serialId: serial.id,
                                itemId,
                                eventType: "CHALLAN_CANCELLED",
                                referenceType: "CHALLAN",
                                referenceId: id,
                                note: "Pending delivery cancelled; serial released to stock",
                                createdBy: data.updatedBy
                            });
                        }
                    }
                    if (Number(stock.onHandQuantity || 0) < 0 ||
                        Number(stock.reservedQuantity || 0) < 0 ||
                        Number(stock.availableQuantity || 0) < 0) {
                        throw new Error(`Stock quantity is inconsistent for item ${itemId}`);
                    }
                    await qr.manager.save(RmsItemStockModel, stock);
                }
            }

            for (const existing of existingItems) {
                const submitted = items.find(item => Number(item.itemId) === existing.itemId);
                if (submitted) {
                    await qr.manager.update(RmsChallanItemModel, existing.id, {
                        notes: submitted.notes ?? undefined
                    });
                }
            }

            // Update challan
            await qr.manager.update(RmsChallanModel, id, {
                challanNumber: data.challanNumber,
                quotationId: data.quotationId,
                companyName: data.companyName,
                companyEmail: data.companyEmail,
                notes: data.notes,
                challanStatus: nextStatus,
                updatedBy: data.updatedBy
            });

            await qr.commitTransaction();

            return true;

        } catch (error) {
            await qr.rollbackTransaction();
            console.error("Update challan failed:", error);
            throw error;
        } finally {
            await qr.release();
        }
    }

    // ✅ DELETE
    public async delete(id: number): Promise<boolean> {
        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {
            const serials = await qr.manager.find(RmsSerialNumberModel, {
                where: { challanId: id }
            });
            const serialHistoryCount = await qr.manager.count(RmsSerialEventModel, {
                where: { referenceType: "CHALLAN", referenceId: id }
            });
            if (serials.length || serialHistoryCount) {
                throw new Error("A challan with serial-tracked deliveries cannot be deleted; process a serial return to restore returned units");
            }
            // Get items to restore stock
            const items = await qr.manager.find(RmsChallanItemModel, { where: { challanId: id } });
            const stockRepo = qr.manager.getRepository(RmsItemStockModel);

            for (const item of items) {
                const stock = await stockRepo.findOne({ where: { itemId: item.itemId } });
                if (stock) {
                    stock.onHandQuantity += item.deliveredQuantity || 0;
                    stock.availableQuantity += item.deliveredQuantity || 0;
                    await stockRepo.save(stock);
                }
            }

            // Delete items and challan
            await qr.manager.delete(RmsChallanItemModel, { challanId: id });
            await qr.manager.delete(RmsChallanModel, id);

            await qr.commitTransaction();

            return true;

        } catch (error) {
            await qr.rollbackTransaction();
            console.error("Delete challan failed:", error);
            throw error;
        } finally {
            await qr.release();
        }
    }

    // ✅ GET DATA BY QUOTATION ID OR REF NUMBER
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
}