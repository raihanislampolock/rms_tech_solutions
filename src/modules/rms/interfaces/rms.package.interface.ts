export interface IRmsPackageItemInput {
    id?: number;
    packageId?: number;
    itemId: number;
    quantity: number;
    packagePrice: number;
    itemName?: string;
    itemModel?: string;
    itemType?: string;
    regularPrice?: number;
    warranty?: string;
    files?: string;
    availableQuantity?: number;
}

export interface IRmsPackage {
    id: number;
    packageName: string;
    slug: string;
    tagline?: string | null;
    description?: string | null;
    imageUrl?: string | null;
    totalPrice: number;
    regularTotalPrice: number;
    isActive: boolean;
    isSpecialCard: boolean;
    createdBy?: string | null;
    updatedBy?: string | null;
    createdAt?: Date;
    updatedAt?: Date;
    items: IRmsPackageItemInput[];
    itemCount?: number;
    inStock?: boolean;
}

export interface IRmsPackageRepository {
    createPackage(data: Partial<IRmsPackage>): Promise<IRmsPackage>;
    updatePackage(id: number, data: Partial<IRmsPackage>): Promise<void>;
    getAll(
        searchStr: string,
        statusFilter: string,
        page: number,
        limit: number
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
    }>;
    getById(id: number): Promise<IRmsPackage | null>;
    toggleActive(id: number, isActive: boolean, updatedBy: string): Promise<void>;
    toggleSpecialCard(id: number, isSpecialCard: boolean, updatedBy: string): Promise<void>;
    deletePackage(id: number): Promise<void>;
    getItemDropdown(): Promise<any[]>;
    getHomeSpecialPackages(): Promise<IRmsPackage[]>;
    getWebsitePackages(
        search: string,
        page: number,
        limit: number
    ): Promise<{
        data: IRmsPackage[];
        total: number;
        totalPages: number;
        currentPage: number;
    }>;
    getWebsitePackageBySlug(slug: string): Promise<IRmsPackage | null>;
    getWebsitePackageById(id: number): Promise<IRmsPackage | null>;
}
