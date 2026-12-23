import { AppDataSource } from "../../../init";
import {
    IRmsPackage,
    IRmsPackageItemInput,
    IRmsPackageRepository
} from "../interfaces/rms.package.interface";
import { RmsPackageModel } from "../models/rms.package.model";
import { RmsPackageItemModel } from "../models/rms.package-item.model";

export class RmsPackageRepository implements IRmsPackageRepository {

    private normalizeImageUrl(files: string | null | undefined): string {
        if (!files || files.trim() === "") {
            return "/dist/img/products/no-image.png";
        }
        const value = files.trim();
        if (/^https?:\/\//i.test(value) || value.startsWith("/")) {
            return value;
        }
        return `/${value}`;
    }

    private slugifyText(input: string): string {
        return String(input || "")
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    private async buildUniqueSlug(
        manager: any,
        rawSlug: string,
        fallbackName: string,
        excludeId?: number
    ): Promise<string> {
        const base = this.slugifyText(rawSlug) || this.slugifyText(fallbackName) || `package-${Date.now()}`;
        let candidate = base;
        let counter = 2;

        while (true) {
            const params: any[] = [candidate];
            let sql = `SELECT id FROM rms_packages WHERE slug = $1`;
            if (excludeId) {
                params.push(excludeId);
                sql += ` AND id <> $2`;
            }
            sql += ` LIMIT 1`;
            const existing = await manager.query(sql, params);
            if (!existing.length) {
                return candidate;
            }
            candidate = `${base}-${counter}`;
            counter += 1;
        }
    }

    private async computePackageTotals(
        manager: any,
        items: IRmsPackageItemInput[]
    ): Promise<{ totalPrice: number; regularTotalPrice: number; sanitizedItems: IRmsPackageItemInput[] }> {
        if (!items || !items.length) {
            throw new Error("Please add at least one ERP item to the package.");
        }

        const itemIds = items.map(i => Number(i.itemId)).filter(id => Number.isSafeInteger(id) && id > 0);
        if (!itemIds.length) {
            throw new Error("Valid ERP items are required.");
        }

        const dbItems: any[] = await manager.query(
            `SELECT id, "itemName", "itemPrice" FROM rms_items WHERE id = ANY($1)`,
            [itemIds]
        );

        let totalPrice = 0;
        let regularTotalPrice = 0;
        const sanitizedItems: IRmsPackageItemInput[] = [];

        for (const item of items) {
            const itemId = Number(item.itemId);
            const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
            const pkgPrice = Number(item.packagePrice);

            if (!Number.isSafeInteger(itemId) || itemId <= 0) {
                throw new Error("Invalid item selected in package.");
            }
            if (!Number.isFinite(pkgPrice) || pkgPrice < 0) {
                throw new Error("Item package price must be a valid non-negative number.");
            }

            const dbRow = dbItems.find(d => Number(d.id) === itemId);
            if (!dbRow) {
                throw new Error(`Item #${itemId} does not exist in ERP catalog.`);
            }

            const regularPrice = Number(dbRow.itemPrice || 0);
            totalPrice += pkgPrice * qty;
            regularTotalPrice += regularPrice * qty;

            sanitizedItems.push({
                itemId,
                quantity: qty,
                packagePrice: pkgPrice
            });
        }

        return {
            totalPrice: Number(totalPrice.toFixed(2)),
            regularTotalPrice: Number(regularTotalPrice.toFixed(2)),
            sanitizedItems
        };
    }

    public async createPackage(data: Partial<IRmsPackage>): Promise<IRmsPackage> {
        const runner = AppDataSource.createQueryRunner();
        await runner.connect();
        await runner.startTransaction();

        try {
            const packageName = String(data.packageName || "").trim();
            if (!packageName) {
                throw new Error("Package name is required.");
            }

            const { totalPrice, regularTotalPrice, sanitizedItems } = await this.computePackageTotals(
                runner.manager,
                data.items || []
            );

            const slug = await this.buildUniqueSlug(
                runner.manager,
                String(data.slug || ""),
                packageName
            );

            const pkgEntity = runner.manager.create(RmsPackageModel, {
                packageName,
                slug,
                tagline: data.tagline ? String(data.tagline).trim() : null,
                description: data.description ? String(data.description).trim() : null,
                imageUrl: data.imageUrl ? String(data.imageUrl).trim() : null,
                totalPrice,
                regularTotalPrice,
                isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
                isSpecialCard: Boolean(data.isSpecialCard),
                createdBy: data.createdBy || null,
                updatedBy: data.createdBy || null
            });

            const savedPkg = await runner.manager.save(pkgEntity);

            const itemEntities = sanitizedItems.map(it =>
                runner.manager.create(RmsPackageItemModel, {
                    packageId: savedPkg.id,
                    itemId: it.itemId,
                    quantity: it.quantity,
                    packagePrice: it.packagePrice
                })
            );
            await runner.manager.save(itemEntities);

            await runner.commitTransaction();
            const created = await this.getById(savedPkg.id);
            return created as IRmsPackage;
        } catch (error) {
            await runner.rollbackTransaction();
            throw error;
        } finally {
            await runner.release();
        }
    }

    public async updatePackage(id: number, data: Partial<IRmsPackage>): Promise<void> {
        const runner = AppDataSource.createQueryRunner();
        await runner.connect();
        await runner.startTransaction();

        try {
            const existing = await runner.manager.findOne(RmsPackageModel, { where: { id } });
            if (!existing) {
                throw new Error("Package not found.");
            }

            const packageName = String(data.packageName || "").trim();
            if (!packageName) {
                throw new Error("Package name is required.");
            }

            const { totalPrice, regularTotalPrice, sanitizedItems } = await this.computePackageTotals(
                runner.manager,
                data.items || []
            );

            const slug = await this.buildUniqueSlug(
                runner.manager,
                String(data.slug || ""),
                packageName,
                id
            );

            await runner.manager.update(RmsPackageModel, id, {
                packageName,
                slug,
                tagline: data.tagline ? String(data.tagline).trim() : null,
                description: data.description ? String(data.description).trim() : null,
                imageUrl: data.imageUrl ? String(data.imageUrl).trim() : null,
                totalPrice,
                regularTotalPrice,
                isActive: data.isActive !== undefined ? Boolean(data.isActive) : existing.isActive,
                isSpecialCard: data.isSpecialCard !== undefined ? Boolean(data.isSpecialCard) : existing.isSpecialCard,
                updatedBy: data.updatedBy || null
            });

            await runner.manager.delete(RmsPackageItemModel, { packageId: id });

            const itemEntities = sanitizedItems.map(it =>
                runner.manager.create(RmsPackageItemModel, {
                    packageId: id,
                    itemId: it.itemId,
                    quantity: it.quantity,
                    packagePrice: it.packagePrice
                })
            );
            await runner.manager.save(itemEntities);

            await runner.commitTransaction();
        } catch (error) {
            await runner.rollbackTransaction();
            throw error;
        } finally {
            await runner.release();
        }
    }

    private async attachPackageItems(packages: any[]): Promise<IRmsPackage[]> {
        if (!packages.length) {
            return [];
        }

        const pkgIds = packages.map(p => Number(p.id));
        const rows: any[] = await AppDataSource.query(
            `
            SELECT
                pi.id,
                pi."packageId",
                pi."itemId",
                pi.quantity,
                pi."packagePrice"::numeric AS "packagePrice",
                i."itemName",
                i."itemModel",
                i."itemType",
                i."itemPrice"::numeric AS "regularPrice",
                i.warranty,
                i.files,
                w.slug AS "productSlug",
                w."websiteVisible" AS "productVisible",
                COALESCE(s."availableQuantity", 0)::int AS "availableQuantity"
            FROM rms_package_items pi
            INNER JOIN rms_items i ON i.id = pi."itemId"
            LEFT JOIN website_products w ON w."itemId" = i.id
            LEFT JOIN (
                SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                FROM rms_item_stocks
                GROUP BY "itemId"
            ) s ON s."itemId" = i.id
            WHERE pi."packageId" = ANY($1)
            ORDER BY pi.id ASC
            `,
            [pkgIds]
        );

        return packages.map(pkg => {
            const pkgItems: IRmsPackageItemInput[] = rows
                .filter(r => Number(r.packageId) === Number(pkg.id))
                .map(r => ({
                    id: Number(r.id),
                    packageId: Number(r.packageId),
                    itemId: Number(r.itemId),
                    quantity: Number(r.quantity || 1),
                    packagePrice: Number(r.packagePrice || 0),
                    itemName: r.itemName || "Unknown Item",
                    itemModel: r.itemModel || "",
                    itemType: r.itemType || "",
                    regularPrice: Number(r.regularPrice || 0),
                    warranty: r.warranty || "",
                    files: this.normalizeImageUrl(r.files),
                    availableQuantity: Number(r.availableQuantity || 0),
                    productSlug: r.productVisible && r.productSlug ? r.productSlug : ""
                } as any));

            const firstValidImg = pkgItems.find(
                it => it.files && !it.files.endsWith("no-image.png")
            )?.files;

            const resolvedImage = pkg.imageUrl && String(pkg.imageUrl).trim() !== ""
                ? this.normalizeImageUrl(pkg.imageUrl)
                : (firstValidImg || "/dist/img/products/no-image.png");

            const inStock = pkgItems.length > 0 && pkgItems.every(
                it => Number(it.availableQuantity || 0) >= Number(it.quantity || 1)
            );

            return {
                id: Number(pkg.id),
                packageName: pkg.packageName,
                slug: pkg.slug,
                tagline: pkg.tagline || "",
                description: pkg.description || "",
                imageUrl: resolvedImage,
                totalPrice: Number(pkg.totalPrice || 0),
                regularTotalPrice: Number(pkg.regularTotalPrice || 0),
                isActive: Boolean(pkg.isActive),
                isSpecialCard: Boolean(pkg.isSpecialCard),
                createdBy: pkg.createdBy,
                updatedBy: pkg.updatedBy,
                createdAt: pkg.createdAt || pkg.created_at,
                updatedAt: pkg.updatedAt || pkg.updated_at,
                items: pkgItems,
                itemCount: pkgItems.length,
                inStock
            };
        });
    }

    public async getAll(
        searchStr: string = "",
        statusFilter: string = "all",
        page: number = 1,
        limit: number = 12
    ): Promise<{
        data: IRmsPackage[];
        total: number;
        totalPages: number;
        currentPage: number;
        summary: {
            totalPackages: number;
            activePackages: number;
            specialPackages: number;
            inactivePackages: number;
        };
    }> {
        const offset = (page - 1) * limit;
        const clauses: string[] = [];
        const params: any[] = [];

        if (searchStr) {
            params.push(`%${searchStr}%`);
            clauses.push(`(p."packageName" ILIKE $${params.length} OR COALESCE(p.tagline, '') ILIKE $${params.length} OR p.slug ILIKE $${params.length})`);
        }

        if (statusFilter === "active") {
            clauses.push(`p."isActive" = true`);
        } else if (statusFilter === "inactive") {
            clauses.push(`p."isActive" = false`);
        } else if (statusFilter === "special") {
            clauses.push(`p."isActive" = true AND p."isSpecialCard" = true`);
        }

        const whereSQL = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

        const rows = await AppDataSource.query(
            `
            SELECT p.*
            FROM rms_packages p
            ${whereSQL}
            ORDER BY p.created_at DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
            `,
            [...params, limit, offset]
        );

        const countRes = await AppDataSource.query(
            `SELECT COUNT(*)::int AS total FROM rms_packages p ${whereSQL}`,
            params
        );
        const total = Number(countRes[0]?.total || 0);

        const summaryRes = await AppDataSource.query(`
            SELECT
                COUNT(*)::int AS "totalPackages",
                COUNT(*) FILTER (WHERE "isActive" = true)::int AS "activePackages",
                COUNT(*) FILTER (WHERE "isActive" = true AND "isSpecialCard" = true)::int AS "specialPackages",
                COUNT(*) FILTER (WHERE "isActive" = false)::int AS "inactivePackages"
            FROM rms_packages
        `);

        const summary = {
            totalPackages: Number(summaryRes[0]?.totalPackages || 0),
            activePackages: Number(summaryRes[0]?.activePackages || 0),
            specialPackages: Number(summaryRes[0]?.specialPackages || 0),
            inactivePackages: Number(summaryRes[0]?.inactivePackages || 0)
        };

        const enriched = await this.attachPackageItems(rows);

        return {
            data: enriched,
            total,
            totalPages: Math.ceil(total / limit),
            currentPage: page,
            summary
        };
    }

    public async getById(id: number): Promise<IRmsPackage | null> {
        const rows = await AppDataSource.query(
            `SELECT * FROM rms_packages WHERE id = $1 LIMIT 1`,
            [id]
        );
        if (!rows.length) {
            return null;
        }
        const enriched = await this.attachPackageItems(rows);
        return enriched[0] || null;
    }

    public async toggleActive(id: number, isActive: boolean, updatedBy: string): Promise<void> {
        await AppDataSource.query(
            `UPDATE rms_packages SET "isActive" = $1, "updatedBy" = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
            [isActive, updatedBy, id]
        );
    }

    public async toggleSpecialCard(id: number, isSpecialCard: boolean, updatedBy: string): Promise<void> {
        await AppDataSource.query(
            `UPDATE rms_packages SET "isSpecialCard" = $1, "updatedBy" = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
            [isSpecialCard, updatedBy, id]
        );
    }

    public async deletePackage(id: number): Promise<void> {
        await AppDataSource.query(`DELETE FROM rms_packages WHERE id = $1`, [id]);
    }

    public async getItemDropdown(): Promise<any[]> {
        const rows = await AppDataSource.query(`
            SELECT
                i.id,
                i."itemName",
                i."itemModel",
                i."itemType",
                i."itemPrice",
                i.warranty,
                i.files,
                COALESCE(s."availableQuantity", 0)::int AS "availableQuantity"
            FROM rms_items i
            LEFT JOIN (
                SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                FROM rms_item_stocks
                GROUP BY "itemId"
            ) s ON s."itemId" = i.id
            ORDER BY i."itemName" ASC
        `);

        return rows.map((r: any) => ({
            ...r,
            itemPrice: Number(r.itemPrice || 0),
            files: this.normalizeImageUrl(r.files)
        }));
    }

    public async getHomeSpecialPackages(): Promise<IRmsPackage[]> {
        const rows = await AppDataSource.query(`
            SELECT *
            FROM rms_packages
            WHERE "isActive" = true AND "isSpecialCard" = true
            ORDER BY created_at DESC
            LIMIT 8
        `);
        return await this.attachPackageItems(rows);
    }

    public async getWebsitePackages(
        search: string = "",
        page: number = 1,
        limit: number = 12
    ): Promise<{
        data: IRmsPackage[];
        total: number;
        totalPages: number;
        currentPage: number;
    }> {
        const offset = (page - 1) * limit;
        const params: any[] = [];
        let searchClause = "";

        if (search) {
            params.push(`%${search}%`);
            searchClause = `AND (p."packageName" ILIKE $1 OR COALESCE(p.tagline, '') ILIKE $1 OR COALESCE(p.description, '') ILIKE $1)`;
        }

        const rows = await AppDataSource.query(
            `
            SELECT p.*
            FROM rms_packages p
            WHERE p."isActive" = true ${searchClause}
            ORDER BY p."isSpecialCard" DESC, p.created_at DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
            `,
            [...params, limit, offset]
        );

        const countRes = await AppDataSource.query(
            `SELECT COUNT(*)::int AS total FROM rms_packages p WHERE p."isActive" = true ${searchClause}`,
            params
        );
        const total = Number(countRes[0]?.total || 0);
        const enriched = await this.attachPackageItems(rows);

        return {
            data: enriched,
            total,
            totalPages: Math.ceil(total / limit),
            currentPage: page
        };
    }

    public async getWebsitePackageBySlug(slug: string): Promise<IRmsPackage | null> {
        const rows = await AppDataSource.query(
            `SELECT * FROM rms_packages WHERE slug = $1 AND "isActive" = true LIMIT 1`,
            [slug]
        );
        if (!rows.length) {
            return null;
        }
        const enriched = await this.attachPackageItems(rows);
        return enriched[0] || null;
    }

    public async getWebsitePackageById(id: number): Promise<IRmsPackage | null> {
        const rows = await AppDataSource.query(
            `SELECT * FROM rms_packages WHERE id = $1 AND "isActive" = true LIMIT 1`,
            [id]
        );
        if (!rows.length) {
            return null;
        }
        const enriched = await this.attachPackageItems(rows);
        return enriched[0] || null;
    }
}
