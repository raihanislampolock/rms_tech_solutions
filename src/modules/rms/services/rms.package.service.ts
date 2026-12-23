import {
    IRmsPackage,
    IRmsPackageRepository
} from "../interfaces/rms.package.interface";

export class RmsPackageService {
    private rmsPackageRepository: IRmsPackageRepository;

    constructor(rmsPackageRepository: IRmsPackageRepository) {
        this.rmsPackageRepository = rmsPackageRepository;
    }

    public async create(data: Partial<IRmsPackage>): Promise<IRmsPackage> {
        return await this.rmsPackageRepository.createPackage(data);
    }

    public async update(id: number, data: Partial<IRmsPackage>): Promise<void> {
        return await this.rmsPackageRepository.updatePackage(id, data);
    }

    public async getAll(
        searchStr: string,
        statusFilter: string,
        page: number,
        limit: number
    ) {
        return await this.rmsPackageRepository.getAll(searchStr, statusFilter, page, limit);
    }

    public async getById(id: number): Promise<IRmsPackage | null> {
        return await this.rmsPackageRepository.getById(id);
    }

    public async toggleActive(id: number, isActive: boolean, updatedBy: string): Promise<void> {
        return await this.rmsPackageRepository.toggleActive(id, isActive, updatedBy);
    }

    public async toggleSpecialCard(id: number, isSpecialCard: boolean, updatedBy: string): Promise<void> {
        return await this.rmsPackageRepository.toggleSpecialCard(id, isSpecialCard, updatedBy);
    }

    public async deletePackage(id: number): Promise<void> {
        return await this.rmsPackageRepository.deletePackage(id);
    }

    public async getItemDropdown(): Promise<any[]> {
        return await this.rmsPackageRepository.getItemDropdown();
    }

    public async getHomeSpecialPackages(): Promise<IRmsPackage[]> {
        return await this.rmsPackageRepository.getHomeSpecialPackages();
    }

    public async getWebsitePackages(search: string, page: number, limit: number) {
        return await this.rmsPackageRepository.getWebsitePackages(search, page, limit);
    }

    public async getWebsitePackageBySlug(slug: string): Promise<IRmsPackage | null> {
        return await this.rmsPackageRepository.getWebsitePackageBySlug(slug);
    }

    public async getWebsitePackageById(id: number): Promise<IRmsPackage | null> {
        return await this.rmsPackageRepository.getWebsitePackageById(id);
    }
}
