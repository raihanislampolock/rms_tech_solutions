import { AppDataSource } from "../../../../init";
import { IAppointmentRepository, IErpOverview } from "../interfaces/IDashboardService";

export class DashboardRepository implements IAppointmentRepository {
    public async countTotalUsers(): Promise<number> {
        const result = await AppDataSource.query(`SELECT COUNT(id) AS total FROM public.users`);
        return parseInt(result[0]?.total || "0", 10);
    }

    public async getErpOverview(): Promise<IErpOverview> {
        const safeCount = async (sql: string): Promise<number> => {
            try {
                const rows = await AppDataSource.query(sql);
                return Number(rows[0]?.val || 0);
            } catch {
                return 0;
            }
        };

        const safeRows = async <T>(sql: string): Promise<T[]> => {
            try {
                return await AppDataSource.query(sql);
            } catch {
                return [];
            }
        };

        const [
            totalUsers,
            totalItems,
            totalStockQty,
            lowStockCount,
            inStockSerials,
            totalPurchases,
            totalQuotations,
            totalChallans,
            pendingChallans,
            totalInvoices,
            totalInvoiceRevenue,
            websiteProducts,
            websiteOrders,
            pendingOrders,
            websiteRevenue,
            websiteCustomers,
            totalPackages,
            activePackages,
            recentQuotations,
            recentInvoices,
            recentOrders
        ] = await Promise.all([
            safeCount(`SELECT COUNT(*)::int AS val FROM public.users`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_items`),
            safeCount(`SELECT COALESCE(SUM("availableQuantity"), 0)::int AS val FROM public.rms_item_stocks`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_item_stocks WHERE COALESCE("availableQuantity", 0) <= 5`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_serial_numbers WHERE status = 'IN_STOCK'`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_purchases`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_quotation`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_challans`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_challans WHERE LOWER(COALESCE("challanStatus", 'pending')) = 'pending'`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_invoices`),
            safeCount(`SELECT COALESCE(SUM("totalAmount"), 0)::numeric AS val FROM public.rms_invoices`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.website_products WHERE "websiteVisible" = true`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.website_order`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.website_order WHERE LOWER(COALESCE(status, 'pending')) = 'pending'`),
            safeCount(`SELECT COALESCE(SUM("grandTotal"), 0)::numeric AS val FROM public.website_order`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.website_customers`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_packages`),
            safeCount(`SELECT COUNT(*)::int AS val FROM public.rms_packages WHERE "isActive" = true`),
            safeRows<any>(`
                SELECT id, "refNumber", "companyName", subject, created_at AS "createdAt"
                FROM public.rms_quotation
                ORDER BY created_at DESC
                LIMIT 5
            `),
            safeRows<any>(`
                SELECT id, "invoiceNumber", "companyName", COALESCE("invoiceStatus", 'pending') AS "invoiceStatus", COALESCE("totalAmount", 0)::numeric AS "totalAmount", "createdAt"
                FROM public.rms_invoices
                ORDER BY "createdAt" DESC
                LIMIT 5
            `),
            safeRows<any>(`
                SELECT id, "orderNumber", "customerName", COALESCE(status, 'Pending') AS status, COALESCE("grandTotal", 0)::numeric AS "grandTotal", "createdAt"
                FROM public.website_order
                ORDER BY "createdAt" DESC
                LIMIT 5
            `)
        ]);

        return {
            totalUsers,
            totalItems,
            totalStockQty,
            lowStockCount,
            inStockSerials,
            totalPurchases,
            totalQuotations,
            totalChallans,
            pendingChallans,
            totalInvoices,
            totalInvoiceRevenue,
            websiteProducts,
            websiteOrders,
            pendingOrders,
            websiteRevenue,
            websiteCustomers,
            totalPackages,
            activePackages,
            recentQuotations: recentQuotations.map(r => ({
                id: Number(r.id),
                refNumber: r.refNumber || "",
                companyName: r.companyName || "",
                subject: r.subject || "",
                createdAt: r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-GB") : ""
            })),
            recentInvoices: recentInvoices.map(r => ({
                id: Number(r.id),
                invoiceNumber: r.invoiceNumber || "",
                companyName: r.companyName || "",
                invoiceStatus: r.invoiceStatus || "pending",
                totalAmount: Number(r.totalAmount || 0),
                createdAt: r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-GB") : ""
            })),
            recentOrders: recentOrders.map(r => ({
                id: Number(r.id),
                orderNumber: r.orderNumber || "",
                customerName: r.customerName || "",
                status: r.status || "Pending",
                grandTotal: Number(r.grandTotal || 0),
                createdAt: r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-GB") : ""
            }))
        };
    }
}
