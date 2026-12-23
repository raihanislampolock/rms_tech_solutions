import { Controller } from "../../../core/Controller";
import { NextFunc, HttpRequest, HttpResponse } from "../../../core/Types";
import { RmsPackageService } from "../services/rms.package.service";

export class RmsPackageController extends Controller {

    private rmsPackageService: RmsPackageService;
    private auth = { private: true, public: false };

    constructor() {
        super();
        this.rmsPackageService = this.getService("RmsPackageService");
    }

    public onRegister(): void {
        this.onGet("/rms/rms-packages", [], this.auth.private, this.index);
        this.onGet("/api/rms/rms-packages/all", [], this.auth.private, this.getAll);
        this.onGet("/api/rms/rms-packages/edit/:id", [], this.auth.private, this.edit);
        this.onPost("/rms/rms-packages/create", [], this.auth.private, this.create);
        this.onPut("/api/rms/rms-packages/update/:id", [], this.auth.private, this.update);
        this.onPatch("/api/rms/rms-packages/:id/status", [], this.auth.private, this.toggleStatus);
        this.onPatch("/api/rms/rms-packages/:id/special", [], this.auth.private, this.toggleSpecial);
        this.onDelete("/api/rms/rms-packages/delete/:id", [], this.auth.private, this.remove);
    }

    public async index(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const items = await this.rmsPackageService.getItemDropdown();
            return resp.view("rms/rms-packages/index", {
                pageTitle: "Special Packages | RMS ERP",
                items
            });
        } catch (error) {
            console.error("Error loading packages page:", error);
            return resp.view("rms/rms-packages/index", {
                pageTitle: "Special Packages | RMS ERP",
                items: []
            });
        }
    }

    public async getAll(req: HttpRequest, resp: HttpResponse) {
        try {
            const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
            const status = typeof req.query.status === "string" ? req.query.status.trim() : "all";
            const page = Math.max(1, Number(req.query.page || 1));
            const limit = Math.max(1, Number(req.query.limit || 12));

            const result = await this.rmsPackageService.getAll(search, status, page, limit);
            return resp.json({
                status: true,
                ...result
            });
        } catch (error: any) {
            return resp.status(500).json({
                status: false,
                message: error.message || "Failed to load packages"
            });
        }
    }

    public async edit(req: HttpRequest, resp: HttpResponse) {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid package ID" });
            }

            const pkg = await this.rmsPackageService.getById(id);
            if (!pkg) {
                return resp.status(404).json({ status: false, message: "Package not found" });
            }

            return resp.json({ status: true, data: pkg });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message || "Failed to load package" });
        }
    }

    public async create(req: HttpRequest, resp: HttpResponse) {
        try {
            const { packageName, slug, tagline, description, imageUrl, isActive, isSpecialCard, items } = req.body;
            const createdBy = req.user?.userId || "system";

            const created = await this.rmsPackageService.create({
                packageName,
                slug,
                tagline,
                description,
                imageUrl,
                isActive: Boolean(isActive),
                isSpecialCard: Boolean(isSpecialCard),
                createdBy,
                items
            });

            return resp.status(201).json({
                status: true,
                message: "Package created successfully",
                data: created
            });
        } catch (error: any) {
            return resp.status(400).json({
                status: false,
                message: error.message || "Failed to create package"
            });
        }
    }

    public async update(req: HttpRequest, resp: HttpResponse) {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid package ID" });
            }

            const { packageName, slug, tagline, description, imageUrl, isActive, isSpecialCard, items } = req.body;
            const updatedBy = req.user?.userId || "system";

            await this.rmsPackageService.update(id, {
                packageName,
                slug,
                tagline,
                description,
                imageUrl,
                isActive: Boolean(isActive),
                isSpecialCard: Boolean(isSpecialCard),
                updatedBy,
                items
            });

            return resp.json({
                status: true,
                message: "Package updated successfully"
            });
        } catch (error: any) {
            return resp.status(400).json({
                status: false,
                message: error.message || "Failed to update package"
            });
        }
    }

    public async toggleStatus(req: HttpRequest, resp: HttpResponse) {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid package ID" });
            }

            const isActive = Boolean(req.body.isActive);
            const updatedBy = req.user?.userId || "system";
            await this.rmsPackageService.toggleActive(id, isActive, updatedBy);

            return resp.json({
                status: true,
                message: isActive ? "Package activated" : "Package deactivated"
            });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message || "Status update failed" });
        }
    }

    public async toggleSpecial(req: HttpRequest, resp: HttpResponse) {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid package ID" });
            }

            const isSpecialCard = Boolean(req.body.isSpecialCard);
            const updatedBy = req.user?.userId || "system";
            await this.rmsPackageService.toggleSpecialCard(id, isSpecialCard, updatedBy);

            return resp.json({
                status: true,
                message: isSpecialCard ? "Added to Home Special Package cards" : "Removed from Home Special Package cards"
            });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message || "Update failed" });
        }
    }

    public async remove(req: HttpRequest, resp: HttpResponse) {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid package ID" });
            }

            await this.rmsPackageService.deletePackage(id);
            return resp.json({ status: true, message: "Package deleted" });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message || "Failed to delete package" });
        }
    }
}
