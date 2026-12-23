export interface IErpRecentQuotation {
    id: number;
    refNumber: string;
    companyName: string;
    subject: string;
    createdAt: string;
}

export interface IErpRecentInvoice {
    id: number;
    invoiceNumber: string;
    companyName: string;
    invoiceStatus: string;
    totalAmount: number;
    createdAt: string;
}

export interface IErpRecentOrder {
    id: number;
    orderNumber: string;
    customerName: string;
    status: string;
    grandTotal: number;
    createdAt: string;
}

export interface IErpOverview {
    totalUsers: number;
    totalItems: number;
    totalStockQty: number;
    lowStockCount: number;
    inStockSerials: number;
    totalPurchases: number;
    totalQuotations: number;
    totalChallans: number;
    pendingChallans: number;
    totalInvoices: number;
    totalInvoiceRevenue: number;
    websiteProducts: number;
    websiteOrders: number;
    pendingOrders: number;
    websiteRevenue: number;
    websiteCustomers: number;
    totalPackages: number;
    activePackages: number;
    recentQuotations: IErpRecentQuotation[];
    recentInvoices: IErpRecentInvoice[];
    recentOrders: IErpRecentOrder[];
}

export interface IDashboardService {
    getTotalUserCount(): Promise<number>;
    getErpOverview(): Promise<IErpOverview>;
}

export interface IAppointmentRepository {
    countTotalUsers(): Promise<number>;
    getErpOverview(): Promise<IErpOverview>;
}
