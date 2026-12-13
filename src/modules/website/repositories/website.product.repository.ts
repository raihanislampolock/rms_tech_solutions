import { AppDataSource } from "../../../init";
import {
    IWebsiteProductList,
    IWebsiteProductRepository
} from "../interfaces/website.product.interface";

export class WebsiteProductRepository implements IWebsiteProductRepository {

    public async getManageProducts(
        search: string = "",
        page: number = 1,
        limit: number = 20
    ): Promise<any> {

        try {

            const params: any[] = [];
            let whereSQL = "";

            if (search) {
                params.push(`%${search}%`);
                whereSQL = `
                    WHERE (
                        i."itemName" ILIKE $1
                        OR i."itemModel" ILIKE $1
                        OR i."itemType" ILIKE $1
                    )
                `;
            }

            const offset = (page - 1) * limit;
            const query = `
                SELECT
                    i.id,
                    i."itemName",
                    i."itemModel",
                    i."itemType",
                    i."itemPrice",
                    i.warranty,
                    i.files,
                    COALESCE(s."availableQuantity", 0) AS "availableQuantity",
                    COALESCE(w.featured, false) AS featured,
                    COALESCE(w."websiteVisible", false) AS "websiteVisible",
                    COALESCE(w.slug, '') AS slug
                FROM rms_items i
                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id
                LEFT JOIN website_products w ON w."itemId" = i.id
                ${whereSQL}
                ORDER BY i."itemName" ASC
                LIMIT $${params.length + 1}
                OFFSET $${params.length + 2}
            `;

            const countQuery = `
                SELECT COUNT(*)::int AS total
                FROM rms_items i
                ${whereSQL}
            `;

            const rows = await AppDataSource.query(
                query,
                [...params, limit, offset]
            );
            const count = await AppDataSource.query(countQuery, params);
            const total = Number(count[0]?.total || 0);

            return {
                data: rows.map((product: any) => ({
                    ...product,
                    files: this.normalizeImageUrl(product.files)
                })),
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: page
            };

        } catch (error) {

            console.error("Error fetching website catalog management products:", error);
            throw new Error("Failed to load website catalog products.");

        }

    }

    public async saveWebsiteProduct(
        itemId: number,
        slug: string,
        websiteVisible: boolean,
        featured: boolean
    ): Promise<void> {

        try {

            const items = await AppDataSource.query(
                `SELECT id, "itemName" FROM rms_items WHERE id = $1 LIMIT 1`,
                [itemId]
            );

            if (!items.length) {
                throw new Error("The selected ERP item does not exist.");
            }

            if (featured && !websiteVisible) {
                throw new Error("A featured product must also be visible on the website.");
            }

            const baseSlug = slug.trim() || `${items[0].itemName}-${itemId}`;
            const normalizedSlug = baseSlug
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, "");

            if (!normalizedSlug) {
                throw new Error("Enter a valid product URL slug.");
            }

            const duplicate = await AppDataSource.query(
                `SELECT "itemId" FROM website_products WHERE slug = $1 AND "itemId" <> $2 LIMIT 1`,
                [normalizedSlug, itemId]
            );

            if (duplicate.length) {
                throw new Error("That product URL is already in use. Choose another slug.");
            }

            const existing = await AppDataSource.query(
                `SELECT id FROM website_products WHERE "itemId" = $1 LIMIT 1`,
                [itemId]
            );

            if (existing.length) {
                await AppDataSource.query(
                    `UPDATE website_products
                     SET featured = $1, "websiteVisible" = $2, slug = $3, updated_at = CURRENT_TIMESTAMP
                     WHERE "itemId" = $4`,
                    [featured, websiteVisible, normalizedSlug, itemId]
                );
            } else {
                await AppDataSource.query(
                    `INSERT INTO website_products ("itemId", featured, "websiteVisible", slug)
                     VALUES ($1, $2, $3, $4)`,
                    [itemId, featured, websiteVisible, normalizedSlug]
                );
            }

        } catch (error) {

            console.error("Error saving website catalog product:", error);
            throw error;

        }

    }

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

    public async getFeaturedProducts(): Promise<IWebsiteProductList[]> {

        try {

            const query = `
                SELECT

                    i.id,
                    i."itemName",
                    i."itemModel",
                    i."itemPrice",
                    i.files,

                    COALESCE(
                        s."availableQuantity",
                        0
                    ) AS "availableQuantity",

                    w.featured,
                    w."websiteVisible",
                    w.slug

                FROM rms_items i

                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id

                INNER JOIN website_products w
                    ON w."itemId" = i.id

                WHERE

                    w.featured = true

                    AND

                    w."websiteVisible" = true

                ORDER BY

                    i."itemName" ASC

                LIMIT 8
            `;

            const rows = await AppDataSource.query(query);

            return rows.map((product: any) => ({
                ...product,
                files: this.normalizeImageUrl(product.files)
            }));

        } catch (error) {

            console.error("Error fetching featured products:", error);
            throw new Error("Failed to fetch featured products.");

        }

    }

    public async getProductBySlug(slug: string): Promise<any> {

        try {

            const query = `
                SELECT

                    i.id,
                    i."itemName",
                    i."itemModel",
                    i."itemPrice",
                    i."itemConfigurations",
                    i."manufactureOrigin",
                    i."itemType",
                    i.warranty,
                    i.files,

                    COALESCE(
                        s."availableQuantity",
                        0
                    ) AS "availableQuantity",

                    w.featured,
                    w."websiteVisible",
                    w.slug

                FROM rms_items i

                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id

                INNER JOIN website_products w
                    ON w."itemId" = i.id

                WHERE

                    w.slug = $1

                    AND w."websiteVisible" = true

                LIMIT 1
            `;

            const result = await AppDataSource.query(query, [slug]);

            if (!result.length) {
                return null;
            }

            const product = result[0];

            return {
                ...product,
                files: this.normalizeImageUrl(product.files)
            };

        } catch (error) {

            console.error("Error fetching product details:", error);
            throw new Error("Failed to fetch product details.");

        }

    }

    public async getProducts(
        search: string = "",
        category: string = "",
        page: number = 1,
        limit: number = 12
    ): Promise<any> {

        try {

            const offset = (page - 1) * limit;

            const whereClauses: string[] = [
                `w."websiteVisible" = true`
            ];

            const params: any[] = [];

            if (search) {

                whereClauses.push(`

                    (

                        i."itemName" ILIKE $${params.length + 1}

                        OR

                        i."itemModel" ILIKE $${params.length + 1}

                    )

                `);

                params.push(`%${search}%`);

            }

            if (category) {

                whereClauses.push(`

                    i."itemType" = $${params.length + 1}

                `);

                params.push(category);

            }

            const whereSQL =
                whereClauses.length > 0
                    ? `WHERE ${whereClauses.join(" AND ")}`
                    : "";

            const query = `
                SELECT

                    i.id,
                    i."itemName",
                    i."itemModel",
                    i."itemPrice",
                    i.files,
                    i."itemType",
                    w.slug,

                    COALESCE(
                        s."availableQuantity",
                        0
                    ) AS "availableQuantity"

                FROM rms_items i

                INNER JOIN website_products w
                    ON w."itemId" = i.id

                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id

                ${whereSQL}

                ORDER BY

                    i."itemName" ASC

                LIMIT $${params.length + 1}

                OFFSET $${params.length + 2}
            `;

            const countQuery = `
                SELECT

                    COUNT(i.id) AS total

                FROM rms_items i

                INNER JOIN website_products w
                    ON w."itemId" = i.id

                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id

                ${whereSQL}
            `;

            const data = await AppDataSource.query(
                query,
                [...params, limit, offset]
            );

            const normalizedData = data.map((product: any) => ({
                ...product,
                files: this.normalizeImageUrl(product.files)
            }));

            const countResult = await AppDataSource.query(
                countQuery,
                params
            );

            const total = parseInt(countResult[0]?.total || "0", 10);

            return {

                data: normalizedData,

                total,

                totalPages: Math.ceil(total / limit),

                currentPage: page

            };

        } catch (error) {

            console.error("Error fetching website products:", error);
            throw new Error("Failed to fetch website products.");

        }

    }

    public async getProductById(id: number): Promise<any> {

        try {

            const query = `
                SELECT

                    i.id,
                    i."itemName",
                    i."itemModel",
                    i."itemPrice",
                    i."itemConfigurations",
                    i."manufactureOrigin",
                    i."itemType",
                    i.warranty,
                    i.files,

                    COALESCE(
                        s."availableQuantity",
                        0
                    ) AS "availableQuantity",

                    w.featured,
                    w."websiteVisible",
                    w.slug

                FROM rms_items i

                LEFT JOIN (
                    SELECT "itemId", SUM("availableQuantity") AS "availableQuantity"
                    FROM rms_item_stocks
                    GROUP BY "itemId"
                ) s ON s."itemId" = i.id

                INNER JOIN website_products w
                    ON w."itemId" = i.id

                WHERE i.id = $1

                    AND w."websiteVisible" = true

                LIMIT 1
            `;

            const result = await AppDataSource.query(query, [id]);

            if (!result.length) {
                return null;
            }

            const product = result[0];

            return {

                ...product,

                files: this.normalizeImageUrl(product.files)

            };

        } catch (error) {

            console.error("Error fetching product by id:", error);

            throw new Error("Failed to fetch product.");

        }

    }

}