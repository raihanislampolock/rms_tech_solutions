import { HttpRequest, HttpResponse, NextFunc } from "../../../core/Types";
import { WebsiteNoticeRepository } from "../repositories/website.notice.repository";

const websiteNoticeRepository = new WebsiteNoticeRepository();

export async function websiteNoticeContext(
    req: HttpRequest,
    res: HttpResponse,
    next: NextFunc
): Promise<void> {

    if (
        req.path !== "/website" &&
        req.path !== "/website/" &&
        !req.path.startsWith("/website/")
    ) {
        return next();
    }

    try {
        const notice = await websiteNoticeRepository.getCurrentNotice();
        res.locals.websiteNotice = notice && notice.enabled && notice.message.trim()
            ? notice
            : null;
    } catch (error) {
        console.error("Website notice context error:", error);
        res.locals.websiteNotice = null;
    }

    next();

}
