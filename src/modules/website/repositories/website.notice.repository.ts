import { AppDataSource } from "../../../init";
import { WebsiteNoticeModel } from "../models/website.notice.model";

export class WebsiteNoticeRepository {

    public async getCurrentNotice(): Promise<WebsiteNoticeModel | null> {

        try {
            return await AppDataSource.getRepository(WebsiteNoticeModel).findOneBy({ id: 1 });
        } catch (error) {
            console.error("Error fetching website notice:", error);
            throw new Error("Failed to fetch website notice.");
        }

    }

    public async saveNotice(message: string, enabled: boolean): Promise<void> {

        try {
            await AppDataSource.getRepository(WebsiteNoticeModel).upsert(
                { id: 1, message, enabled },
                ["id"]
            );
        } catch (error) {
            console.error("Error saving website notice:", error);
            throw new Error("Failed to save website notice.");
        }

    }

}
