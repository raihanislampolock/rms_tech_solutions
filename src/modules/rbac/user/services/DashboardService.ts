import { IDashboardService, IErpOverview } from "../interfaces/IDashboardService";
import { DashboardRepository } from "../repositories/DashboardRepository";

export class DashboardService implements IDashboardService {
  private dashboardRepo: DashboardRepository;

  constructor() {
    this.dashboardRepo = new DashboardRepository();
  }

  public async getTotalUserCount(): Promise<number> {
    return await this.dashboardRepo.countTotalUsers();
  }

  public async getErpOverview(): Promise<IErpOverview> {
    return await this.dashboardRepo.getErpOverview();
  }
}
