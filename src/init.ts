
import { DataSource } from "typeorm";
import { Config } from "./core/Config";
import fs from "fs";

import { UserModel } from "./modules/rbac/user/models/user.model";
import { RoleModel } from "./modules/rbac/role/models/role.model";
import { ProviderModel } from "./modules/rbac/user/models/provider.model";
import { PermissionModel } from "./modules/rbac/permission/modals/permission.model";
import { EmailConfigModel } from "./modules/it/email-admin/models/email.config.model";

import { RmsItemsModel } from "./modules/rms/models/rms.items.model";
import { RmsItemStockModel } from "./modules/rms/models/rms.itemstock.model";
import { RmsPurchaseModel } from "./modules/rms/models/rms.purchase.model";
import { RmsPurchaseItemModel } from "./modules/rms/models/rms.purchase.item.model";
import { RmsStockTransactionModel } from "./modules/rms/models/rms.stock.transaction.model";
import { RmsQuotationModel } from "./modules/rms/models/rms.quotation.model";
import { RmsQuotationItemModel } from "./modules/rms/models/rms.quotation.Item.model";
import { RmsStockMovementModel } from "./modules/rms/models/rms.stock-movement.model";
import { RmsChallanModel } from "./modules/rms/models/rms.challan.model";
import { RmsChallanItemModel } from "./modules/rms/models/rms.challan.item.model";
import { RmsInvoiceModel } from "./modules/rms/models/rms.invoice.model";
import { RmsInvoiceItemModel } from "./modules/rms/models/rms.invoice.item.model";
import { RmsTermsAndConditionsModel } from "./modules/rms/models/rms.terms.and.conditions.modal";

import { WebsiteProductModel } from "./modules/website/models/website.product.model";
import { WebsiteOrder } from "./modules/website/models/website_order";
import { WebsiteOrderItem } from "./modules/website/models/website_order_items";
import { WebsiteCustomer } from "./modules/website/models/website.customer.model";
import { WebsiteNoticeModel } from "./modules/website/models/website.notice.model";

import { RmsMediaModel } from "./modules/rms-media/models/RmsMediaModel";
import { RmsSerialNumberModel } from "./modules/rms/models/rms.serial-number.model";
import { RmsSerialEventModel } from "./modules/rms/models/rms.serial-event.model";
import { RmsPackageModel } from "./modules/rms/models/rms.package.model";
import { RmsPackageItemModel } from "./modules/rms/models/rms.package-item.model";

import { v4 as uuidv4 } from "uuid";
import { digestPassword } from "./utils/password";

// --------------------------------------------------
// CONFIGURATION
// --------------------------------------------------

const APP_CONFIG: Config = new Config(
    JSON.parse(fs.readFileSync("config.json", "utf8"))
);

// --------------------------------------------------
// DATABASE CONNECTION
// --------------------------------------------------

export const AppDataSource = new DataSource({
    type: "postgres",
    host: process.env.DB_HOST || APP_CONFIG.postgres.dbHost || "localhost",
    port: Number(process.env.DB_PORT || APP_CONFIG.postgres.dbPort) || 5432,
    username: process.env.DB_USER || APP_CONFIG.postgres.dbUser || "postgres",
    password: process.env.DB_PASSWORD || APP_CONFIG.postgres.dbPassword || "secret",
    database: process.env.DB_NAME || APP_CONFIG.postgres.dbName || "rms_portal",

    entities: [
        UserModel,
        RoleModel,
        ProviderModel,
        PermissionModel,
        EmailConfigModel,

        RmsItemsModel,
        RmsItemStockModel,
        RmsPurchaseModel,
        RmsPurchaseItemModel,
        RmsStockTransactionModel,
        RmsQuotationModel,
        RmsQuotationItemModel,
        RmsStockMovementModel,
        RmsChallanModel,
        RmsChallanItemModel,
        RmsInvoiceModel,
        RmsInvoiceItemModel,
        RmsTermsAndConditionsModel,

        WebsiteProductModel,
        WebsiteOrder,
        WebsiteOrderItem,
        WebsiteCustomer,
        WebsiteNoticeModel,

        RmsMediaModel,
        RmsSerialNumberModel,
        RmsSerialEventModel,
        RmsPackageModel,
        RmsPackageItemModel
    ],

    synchronize: true,
    logging: false
});

// --------------------------------------------------
// INITIALIZE DATABASE
// --------------------------------------------------

export const initializeDatabase = async (): Promise<void> => {

    const maxRetries = 5;
    let retries = 0;

    while (retries < maxRetries) {

        try {

            if (!AppDataSource.isInitialized) {
                await AppDataSource.initialize();
            }

            console.log("Connected to PostgreSQL with TypeORM");

            await createSequences();

            await ensureBootstrapAdmin();

            console.log("Database initialization completed successfully.");

            return;

        } catch (error) {

            console.error("Database initialization error:", error);

            if (AppDataSource.isInitialized) {
                await AppDataSource.destroy().catch(() => undefined);
            }

            retries++;

            if (retries < maxRetries) {
                console.log(`Retrying database connection... (${retries}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, 5000));
            }
        }
    }

    console.error("Maximum retries reached. Could not initialize database.");

    process.exit(1);
};

// --------------------------------------------------
// CREATE SUPER ADMIN
// --------------------------------------------------

const ensureBootstrapAdmin = async (): Promise<void> => {

    await AppDataSource.transaction(async manager => {

        // Prevent simultaneous bootstrap operations.
        await manager.query(
            "SELECT pg_advisory_xact_lock($1::bigint)",
            [74618291]
        );

        const roles = manager.getRepository(RoleModel);

        let role = await roles.findOne({
            where: { slug: "super_admin" }
        });

        // Create SuperAdmin role if missing.
        if (!role) {

            role = roles.create({
                roleId: uuidv4(),
                name: "SuperAdmin",
                slug: "super_admin",
                description: "Super Administrator with full access",
                status: true
            });

            role = await roles.save(role);

            console.log("Created SuperAdmin role.");
        }

        const users = manager.getRepository(UserModel);

        // Bootstrap environment configuration.
        const empId =
            process.env.ADMIN_BOOTSTRAP_EMP_ID?.trim() || "9000";

        const name =
            process.env.ADMIN_BOOTSTRAP_NAME?.trim() || "System Administrator";

        const email =
            process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() || null;

        const phone =
            process.env.ADMIN_BOOTSTRAP_PHONE?.trim() || "8800000000000";

        const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

        const resetExistingPassword =
            process.env.ADMIN_BOOTSTRAP_RESET_EXISTING_PASSWORD === "true";

        // Validate configuration.
        if (!empId || empId.length > 10) {
            throw new Error("ADMIN_BOOTSTRAP_EMP_ID must be between 1 and 10 characters.");
        }

        if (name.length > 50) {
            throw new Error("ADMIN_BOOTSTRAP_NAME must be at most 50 characters.");
        }

        if ((email && email.length > 50) || phone.length > 15) {
            throw new Error("Bootstrap email must be at most 50 characters and phone at most 15 characters.");
        }

        if (password && password.length > 255) {
            throw new Error("ADMIN_BOOTSTRAP_PASSWORD must be at most 255 characters.");
        }

        const existingUser = await users.findOne({
            where: { empId }
        });

        // Password required only when creating or resetting.
        if ((!existingUser || resetExistingPassword) && !password) {
            throw new Error(
                `Set ADMIN_BOOTSTRAP_PASSWORD to ${
                    existingUser ? "reset" : "create"
                } the SuperAdmin account for employee ID "${empId}".`
            );
        }

        // Existing user: update role only if necessary.
        if (existingUser) {

            const roleChanged = existingUser.roleId !== role.roleId;

            existingUser.roleId = role.roleId;

            if (resetExistingPassword) {
                existingUser.password = digestPassword(
                    password!,
                    APP_CONFIG.authSecret,
                    APP_CONFIG.authSalt
                );
            }

            if (roleChanged || resetExistingPassword) {

                await users.save(existingUser);

                console.log(
                    `Updated SuperAdmin account for employee ID "${empId}".`
                );

            } else {

                console.log(
                    `SuperAdmin account already exists for employee ID "${empId}".`
                );
            }

            return;
        }

        // Create initial SuperAdmin.
        const admin = users.create({

            userId: uuidv4(),

            username: name,

            empId,

            password: digestPassword(
                password!,
                APP_CONFIG.authSecret,
                APP_CONFIG.authSalt
            ),

            roleId: role.roleId,

            gender: null,

            dateOfBirth: null,

            email,

            phone,

            address: null,

            files: null,

            isActive: true
        });

        await users.save(admin);

        console.log(
            `Created initial SuperAdmin account for employee ID "${empId}".`
        );

    });
};

// --------------------------------------------------
// CREATE DATABASE SEQUENCES
// --------------------------------------------------

const createSequences = async (): Promise<void> => {

    const sequences = [
        "rms_ref_seq",
        "rms_delivery_seq",
        "rms_purchase_seq",
        "rms_challan_seq",
        "rms_invoice_seq"
    ];

    try {

        for (const sequence of sequences) {

            await AppDataSource.query(`
                CREATE SEQUENCE IF NOT EXISTS ${sequence}
                START WITH 1
                INCREMENT BY 1
                NO MINVALUE
                NO MAXVALUE
                CACHE 1;
            `);

        }

        console.log("Database sequences initialized successfully.");

    } catch (error) {

        console.error("Error creating database sequences:", error);

        throw error;
    }
};
