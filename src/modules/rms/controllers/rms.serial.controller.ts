import { Controller } from "../../../core/Controller";
import { HttpRequest, HttpResponse, NextFunc } from "../../../core/Types";
import { RmsSerialService } from "../services/rms.serial.service";

export class RmsSerialController extends Controller {
    private readonly service = new RmsSerialService();
    private readonly auth = { private: true, public: false };

    public onRegister(): void {
        this.onGet("/rms/serials", [], this.auth.private, this.index);
        this.onGet("/api/rms/serials/reconciliation-options", [], this.auth.private, this.reconciliationOptions);
        this.onGet("/api/rms/serials/purchase-lines/:itemId", [], this.auth.private, this.purchaseLines);
        this.onGet("/api/rms/serials/available/:itemId", [], this.auth.private, this.available);
        this.onGet("/api/rms/serials/lookup/:serialNumber", [], this.auth.private, this.lookup);
        this.onPost("/api/rms/serials/reconcile", [], this.auth.private, this.reconcile);
        this.onPost("/api/rms/serials/return", [], this.auth.private, this.returnSerials);
    }

    public async index(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        return resp.view("rms/rms-serials/index");
    }

    public async available(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const itemId = Number(req.params.itemId);
            if (!Number.isInteger(itemId) || itemId <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid item ID" });
            }
            return resp.json({ status: true, data: await this.service.getAvailable(itemId) });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message });
        }
    }

    public async reconciliationOptions(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            return resp.json({ status: true, data: await this.service.getReconciliationOptions() });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message });
        }
    }

    public async purchaseLines(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const itemId = Number(req.params.itemId);
            if (!Number.isInteger(itemId) || itemId <= 0) {
                return resp.status(400).json({ status: false, message: "Invalid item ID" });
            }
            return resp.json({ status: true, data: await this.service.getPurchaseLines(itemId) });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message });
        }
    }

    public async lookup(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const serialNumber = String(req.params.serialNumber || "").trim();
            if (!serialNumber) {
                return resp.status(400).json({ status: false, message: "Serial number is required" });
            }
            const data = await this.service.getHistory(serialNumber);
            if (!data) {
                return resp.status(404).json({ status: false, message: "Serial number not found" });
            }
            return resp.json({ status: true, data });
        } catch (error: any) {
            return resp.status(500).json({ status: false, message: error.message });
        }
    }

    public async returnSerials(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const { serialNumbers, note } = req.body;
            if (!Array.isArray(serialNumbers) || serialNumbers.length === 0) {
                return resp.status(400).json({ status: false, message: "At least one serial number is required" });
            }
            await this.service.returnSerials(
                serialNumbers.map((value: unknown) => String(value).trim()),
                typeof note === "string" ? note.trim() : "",
                req.user?.userId ? String(req.user.userId) : "system"
            );
            return resp.json({ status: true, message: "Returned serials restored to stock" });
        } catch (error: any) {
            return resp.status(this.getErrorStatus(error)).json({ status: false, message: error.message });
        }
    }

    public async reconcile(req: HttpRequest, resp: HttpResponse, next: NextFunc) {
        try {
            const { itemId, purchaseItemId, serialNumbers, note } = req.body;
            if (!Array.isArray(serialNumbers) || serialNumbers.length === 0) {
                return resp.status(400).json({ status: false, message: "At least one serial number is required" });
            }
            await this.service.reconcile(
                Number(itemId),
                Number(purchaseItemId),
                serialNumbers.map((value: unknown) => String(value)),
                typeof note === "string" ? note.trim() : "",
                req.user?.userId ? String(req.user.userId) : "system"
            );
            return resp.json({ status: true, message: "Opening stock serials reconciled" });
        } catch (error: any) {
            return resp.status(this.getErrorStatus(error)).json({ status: false, message: error.message });
        }
    }

    private getErrorStatus(error: any): number {
        return error?.driverError || error?.code ? 500 : 400;
    }
}
