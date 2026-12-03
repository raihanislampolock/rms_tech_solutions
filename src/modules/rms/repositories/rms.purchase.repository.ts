import { AppDataSource } from "../../../init";
import { IRmsPurchase, IRmsPurchaseItem, IRmsPurchaseRepository, IRmsPurchaseItemRepository } from "../interfaces/rms.purchase.interface";
import { RmsPurchaseModel } from "../models/rms.purchase.model";
import { RmsPurchaseItemModel } from "../models/rms.purchase.item.model";
import { RmsStockMovementModel } from "../models/rms.stock-movement.model";
import { RmsItemsModel } from "../models/rms.items.model";
import { RmsItemStockModel } from "../models/rms.itemstock.model";
import { RmsSerialNumberModel } from "../models/rms.serial-number.model";
import { RmsSerialEventModel } from "../models/rms.serial-event.model";

export class RmsPurchaseRepository implements IRmsPurchaseRepository {

    private purchaseRepo = AppDataSource.getRepository(RmsPurchaseModel);
    private purchaseitemRepo = AppDataSource.getRepository(RmsPurchaseItemModel);

    // ✅ CREATE (Parent + Items)
    public async create(data: any): Promise<any> {

        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {

            // 👉 1. Save Purchase
            const purchase = qr.manager.create(RmsPurchaseModel, {
                purchaseNumber: data.purchaseNumber,
                supplierName: data.supplierName,
                supplierEmail: data.supplierEmail,
                purchaseStatus: data.purchaseStatus,
                notes: data.notes,
                files: data.files,
                createdBy: data.createdBy
            });

            const savedPurchase = await qr.manager.save(purchase);
            const submittedSerials = new Set<string>();

            // 👉 2. Process Items
            for (const item of data.items) {
                const quantity = Number(item.quantity);
                const itemId = Number(item.itemId);
                if (!Number.isInteger(itemId) || itemId <= 0) {
                    throw new Error("Valid item ID is required for every purchase line");
                }
                const catalogItem = await qr.manager.findOne(RmsItemsModel, {
                    where: { id: itemId },
                    lock: { mode: "pessimistic_write" }
                });
                if (!catalogItem) throw new Error(`Item ${itemId} was not found`);

                // 👉 Save purchase item
                const purchaseItem = qr.manager.create(RmsPurchaseItemModel, {
                    purchaseId: savedPurchase.id,
                    itemId,
                    quantity,
                    unitPrice: item.unitPrice,
                    totalPrice: item.totalPrice,
                    warranty: item.warranty ?? catalogItem.warranty ?? null,
                    notes: item.description || '',
                    createdBy: data.createdBy
                });

                const savedPurchaseItem = await qr.manager.save(purchaseItem);
                for (const serialNumber of this.validateSerialNumbers(item)) {
                    if (submittedSerials.has(serialNumber)) {
                        throw new Error(`Duplicate serial number in purchase: ${serialNumber}`);
                    }
                    submittedSerials.add(serialNumber);
                    const serial = await qr.manager.save(RmsSerialNumberModel, {
                        serialNumber,
                        itemId,
                        status: "IN_STOCK",
                        purchaseId: savedPurchase.id,
                        purchaseItemId: savedPurchaseItem.id,
                        supplierName: data.supplierName
                    });
                    await qr.manager.save(RmsSerialEventModel, {
                        serialId: serial.id,
                        itemId,
                        eventType: "PURCHASE_RECEIVED",
                        referenceType: "PURCHASE",
                        referenceId: savedPurchase.id,
                        note: `Received from ${data.supplierName || "supplier"}`,
                        createdBy: data.createdBy
                    });
                }

                // 👉 Update Item Price
                await qr.manager.update(RmsItemsModel, itemId, {
                    itemPrice: item.unitPrice
                });

                // 👉 Update Stock
                const stockRepo = qr.manager.getRepository(RmsItemStockModel);
                let stock = await stockRepo.findOne({
                    where: { itemId },
                    lock: { mode: "pessimistic_write" },
                    loadEagerRelations: false
                });

                if (stock) {
                    stock.onHandQuantity = Number(stock.onHandQuantity || 0) + quantity;
                    stock.availableQuantity = Number(stock.availableQuantity || 0) + quantity;
                    stock.lastPurchasePrice = item.unitPrice;
                    stock.lastPurchaseDate = new Date();
                } else {
                    stock = stockRepo.create({
                        itemId,
                        onHandQuantity: quantity,
                        reservedQuantity: 0,
                        availableQuantity: quantity,
                        lastPurchasePrice: item.unitPrice,
                        lastPurchaseDate: new Date(),
                        createdBy: data.createdBy
                    });
                }

                await stockRepo.save(stock);

                // 👉 Stock Movement
                await qr.manager.save(RmsStockMovementModel, {
                    itemId,
                    quantity,
                    movementType: "PURCHASE",
                    referenceId: savedPurchase.id,
                    note: "Purchase Created"
                });
            }

            await qr.commitTransaction();

            return {
                status: true,
                message: "Purchase created successfully",
                data: savedPurchase
            };

        } catch (err) {
            await qr.rollbackTransaction();
            throw err;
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
                WHERE p."purchaseNumber" ILIKE $1
                OR p."supplierName" ILIKE $1
                OR i."itemName" ILIKE $1
            `;
            params.push(`%${searchStr}%`);
        }

        const query = `
            SELECT
                p.id,
                p."purchaseNumber",
                p.files,
                p."supplierName",
                p."supplierEmail",
                p."purchaseStatus",
                p.notes,
                i.id AS "itemId",
                i."itemName",
                i."itemType",
                i."itemModel",
                i."itemConfigurations",
                i."manufactureOrigin",
                COALESCE(pi.warranty, i.warranty) AS warranty,
                pi.quantity,
                pi."unitPrice",
                pi.notes AS "itemNotes",
                (pi.quantity * pi."unitPrice"::numeric) AS "totalPrice",
                u."empId" AS "createdBy",
                u2."empId" AS "updatedBy",
                u.username,
                p."createdAt",
                p."updatedAt"
            FROM public.rms_purchases p
            LEFT JOIN public.rms_purchase_items pi
                ON p.id = pi."purchaseId"
            LEFT JOIN public.rms_items i
                ON pi."itemId" = i.id
            LEFT JOIN public.users u
                ON p."createdBy" = u."userId"
            LEFT JOIN public.users u2
                ON p."updatedBy" = u2."userId"
            ${whereSQL}
            ORDER BY p."createdAt" DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `;

        const data = await AppDataSource.query(query, [...params, limit, offset]);

        const countResult = await AppDataSource.query(
            `SELECT COUNT(*) FROM public.rms_purchases`
        );

        const total = parseInt(countResult[0].count, 10);

        return {
            data,
            total,
            totalPages: Math.ceil(total / limit),
            currentPage: page
        };
    }

    // ✅ EDIT (single with items)
    public async edit(id: number): Promise<any> {

        const query = `
            SELECT
                p.id,
                p."purchaseNumber",
                p.files,
                p."supplierName",
                p."supplierEmail",
                p."purchaseStatus",
                p.notes,
                p."createdAt",
                p."updatedAt",
                pi."itemId",
                pi.id AS "purchaseItemId",
                u.username,
                i."itemName",
                i."itemType",
                i."itemModel",
                i."itemConfigurations",
                i."itemPrice",
                COALESCE(pi.warranty, i.warranty) AS warranty,
                pi.quantity,
                pi."unitPrice",
                pi."totalPrice",
                pi.notes AS "itemNotes"
            FROM rms_purchases p
            LEFT JOIN rms_purchase_items pi
                ON pi."purchaseId" = p.id
            LEFT JOIN rms_items i
                ON i.id = pi."itemId"
            LEFT JOIN public.users u
                ON p."createdBy" = u."userId"
            WHERE p.id = $1
        `;

        const rows = await AppDataSource.query(query, [id]);

        if (!rows.length) return null;
        const serialRows = await AppDataSource.query(
            `SELECT "purchaseItemId", "serialNumber" FROM public.rms_serial_numbers WHERE "purchaseId" = $1 ORDER BY id`,
            [id]
        );
        const serialsByPurchaseItem = new Map<number, string[]>();
        for (const serial of serialRows) {
            const purchaseItemId = Number(serial.purchaseItemId);
            const serials = serialsByPurchaseItem.get(purchaseItemId) || [];
            serials.push(serial.serialNumber);
            serialsByPurchaseItem.set(purchaseItemId, serials);
        }

        // ✅ GROUP DATA (same pattern you used)
        const purchase = {
            id: rows[0].id,
            purchaseNumber: rows[0].purchaseNumber,
            supplierName: rows[0].supplierName,
            supplierEmail: rows[0].supplierEmail,
            purchaseStatus: rows[0].purchaseStatus,
            notes: rows[0].notes,
            files: rows[0].files,
            username: rows[0].username,
            createdAt: rows[0].createdAt,
            updatedAt: rows[0].updatedAt,

            items: rows.map((r: any) => ({
                itemId: r.itemId,
                purchaseItemId: r.purchaseItemId,
                itemName: r.itemName,
                itemType: r.itemType,
                itemModel: r.itemModel,
                itemConfigurations: r.itemConfigurations,
                warranty: r.warranty || "",
                itemPrice: Number(r.itemPrice),   // master price
                unitPrice: Number(r.unitPrice),   // purchase price
                quantity: Number(r.quantity),
                serialNumbers: serialsByPurchaseItem.get(Number(r.purchaseItemId)) || [],
                totalPrice: Number(r.totalPrice),
                description: r.itemNotes || ''
            }))
        };

        return purchase;
    }

    // ✅ UPDATE (Parent + Replace Items)
    public async update(id: number, data: any): Promise<any> {

        const qr = AppDataSource.createQueryRunner();
        await qr.connect();
        await qr.startTransaction();

        try {

            // 👉 1. Get old items
            const oldItems = await qr.manager.find(RmsPurchaseItemModel, {
                where: { purchaseId: id }
            });
            const existingSerials = await qr.manager.find(RmsSerialNumberModel, {
                where: { purchaseId: id }
            });
            if (existingSerials.length) {
                const existingPurchase = await qr.manager.findOne(RmsPurchaseModel, { where: { id } });
                if (existingPurchase?.supplierName !== data.supplierName) {
                    throw new Error("Supplier cannot be changed after serial numbers have been received");
                }
                if (!Array.isArray(data.items) || data.items.length !== oldItems.length) {
                    throw new Error("Received purchase item lines cannot be changed; create a correcting purchase to preserve serial history");
                }
                for (const oldItem of oldItems) {
                    const submitted = data.items.find((item: any) => Number(item.purchaseItemId) === oldItem.id);
                    const oldSerialNumbers = existingSerials
                        .filter(serial => serial.purchaseItemId === oldItem.id)
                        .map(serial => serial.serialNumber).sort();
                    const submittedSerialNumbers = (submitted?.serialNumbers || []).map((value: unknown) => String(value).trim()).sort();
                    if (!submitted ||
                        Number(submitted.itemId) !== oldItem.itemId ||
                        Number(submitted.quantity) !== oldItem.quantity ||
                        oldSerialNumbers.join("\n") !== submittedSerialNumbers.join("\n")) {
                        throw new Error("Received purchase item lines cannot be changed; create a correcting purchase to preserve serial history");
                    }
                }
                await qr.manager.update(RmsPurchaseModel, id, {
                    supplierName: data.supplierName,
                    supplierEmail: data.supplierEmail,
                    purchaseStatus: data.purchaseStatus,
                    notes: data.notes,
                    files: data.files,
                    updatedBy: data.updatedBy
                });
                await qr.commitTransaction();
                return { status: true, message: "Purchase details updated successfully" };
            }

            const stockRepo = qr.manager.getRepository(RmsItemStockModel);

            // 👉 2. REVERSE OLD STOCK
            for (const old of oldItems) {

                const stock = await stockRepo.findOne({ where: { itemId: old.itemId } });

                if (stock) {
                    stock.onHandQuantity -= old.quantity;
                    stock.availableQuantity -= old.quantity;

                    await stockRepo.save(stock);
                }

                // 👉 movement reverse
                await qr.manager.save(RmsStockMovementModel, {
                    itemId: old.itemId,
                    quantity: -old.quantity,
                    files: null,
                    movementType: "PURCHASE_UPDATE_REVERSAL",
                    referenceId: id,
                    note: "Reversal before update"
                });
            }

            // 👉 3. Delete old items
            await qr.manager.delete(RmsPurchaseItemModel, { purchaseId: id });

            // 👉 4. Update purchase
            await qr.manager.update(RmsPurchaseModel, id, {
                supplierName: data.supplierName,
                supplierEmail: data.supplierEmail,
                purchaseStatus: data.purchaseStatus,
                notes: data.notes,
                files: data.files,
                updatedBy: data.updatedBy
            });

            // 👉 5. Insert NEW items
            const submittedSerials = new Set<string>();
            for (const item of data.items) {
                const quantity = Number(item.quantity);
                const itemId = Number(item.itemId);
                const catalogItem = await qr.manager.findOne(RmsItemsModel, { where: { id: itemId } });

                const newItem = qr.manager.create(RmsPurchaseItemModel, {
                    purchaseId: id,
                    itemId,
                    quantity,
                    unitPrice: item.unitPrice,
                    totalPrice: item.totalPrice,
                    warranty: item.warranty ?? catalogItem?.warranty ?? null,
                    notes: item.description || '',
                    createdBy: data.updatedBy
                });

                const savedPurchaseItem = await qr.manager.save(newItem);
                for (const serialNumber of this.validateSerialNumbers(item)) {
                    if (submittedSerials.has(serialNumber)) {
                        throw new Error(`Duplicate serial number in purchase: ${serialNumber}`);
                    }
                    submittedSerials.add(serialNumber);
                    const serial = await qr.manager.save(RmsSerialNumberModel, {
                        serialNumber,
                        itemId,
                        status: "IN_STOCK",
                        purchaseId: id,
                        purchaseItemId: savedPurchaseItem.id,
                        supplierName: data.supplierName
                    });
                    await qr.manager.save(RmsSerialEventModel, {
                        serialId: serial.id,
                        itemId,
                        eventType: "PURCHASE_RECEIVED",
                        referenceType: "PURCHASE",
                        referenceId: id,
                        note: `Received from ${data.supplierName || "supplier"}`,
                        createdBy: data.updatedBy
                    });
                }

                // 👉 Update Item Price
                await qr.manager.update(RmsItemsModel, itemId, {
                    itemPrice: item.unitPrice
                });

                // 👉 Update Stock AGAIN
                let stock = await stockRepo.findOne({
                    where: { itemId },
                    lock: { mode: "pessimistic_write" },
                    loadEagerRelations: false
                });

                if (stock) {
                    stock.onHandQuantity = Number(stock.onHandQuantity || 0) + quantity;
                    stock.availableQuantity = Number(stock.availableQuantity || 0) + quantity;
                    stock.lastPurchasePrice = item.unitPrice;
                    stock.lastPurchaseDate = new Date();
                } else {
                    stock = stockRepo.create({
                        itemId,
                        onHandQuantity: quantity,
                        reservedQuantity: 0,
                        availableQuantity: quantity,
                        lastPurchasePrice: item.unitPrice,
                        lastPurchaseDate: new Date()
                    });
                }

                await stockRepo.save(stock);

                // 👉 Movement again
                await qr.manager.save(RmsStockMovementModel, {
                    itemId,
                    quantity,
                    movementType: "PURCHASE_UPDATE",
                    referenceId: id,
                    note: "After update"
                });
            }

            await qr.commitTransaction();

            return {
                status: true,
                message: "Purchase updated successfully"
            };

        } catch (err) {
            await qr.rollbackTransaction();
            throw err;
        } finally {
            await qr.release();
        }
    }
    // ✅ DROPDOWN
    public async getDataByItemId(): Promise<{ id: string; label: string }[]> {
        const query = `
            SELECT
                i.id,
                CONCAT(
                    i."itemName",' | ',
                    i."itemPrice",' | ',
                    i."itemModel",' | ',
                    COALESCE(i."itemConfigurations",'')
                ) AS label,
                i."itemPrice",
                i."itemName",
                i."itemModel",
                i."itemType",
                i."itemConfigurations",
                i.warranty
            FROM public.rms_items i
            ORDER BY i."itemName"
        `;

        return await AppDataSource.query(query);
    }

    public async getById(id: number) {
        return await AppDataSource.getRepository(RmsPurchaseModel).findOne({
            where: { id },
            relations: ["items"]
        });
    }

    private validateSerialNumbers(item: IRmsPurchaseItem): string[] {
        const quantity = Number(item.quantity);
        const serialNumbers = Array.isArray(item.serialNumbers)
            ? item.serialNumbers.map(value => String(value).trim()).filter(Boolean)
            : [];
        if (!Number.isInteger(quantity) || quantity <= 0) {
            throw new Error(`Invalid purchase quantity for item ${item.itemId}`);
        }
        if (serialNumbers.length !== quantity) {
            throw new Error(`Item ${item.itemId} requires exactly ${quantity} serial numbers`);
        }
        if (new Set(serialNumbers).size !== serialNumbers.length) {
            throw new Error(`Duplicate serial numbers for item ${item.itemId}`);
        }
        return serialNumbers;
    }
}