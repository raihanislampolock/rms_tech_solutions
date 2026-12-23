import { Controller } from "../../../core/Controller";
import { HttpRequest, HttpResponse } from "../../../core/Types";
import { WebsiteCartService } from "../services/website.cart.service";
import { WebsiteProductService } from "../services/website.product.service";
import { RmsPackageService } from "../../rms/services/rms.package.service";

export class WebsiteCartController extends Controller {

    private cartService: WebsiteCartService;
    private productService: WebsiteProductService;
    private packageService: RmsPackageService;

    constructor() {
        super();
        this.cartService = this.getService("WebsiteCartService") as WebsiteCartService;
        this.productService = this.getService("WebsiteProductService") as WebsiteProductService;
        this.packageService = this.getService("RmsPackageService") as RmsPackageService;
    }

    public onRegister(): void {
        this.onPost("/website/cart/add", [], false, this.add);
        this.onPost("/website/cart/add-package", [], false, this.addPackage);
        this.onGet("/website/cart", [], false, this.index);
        this.onPost("/website/cart/update", [], false, this.update);
        this.onPost("/website/cart/remove", [], false, this.remove);
    }

    public async add(req: HttpRequest, resp: HttpResponse) {
        const productId = Number(req.body.id);
        const quantity = Number(req.body.quantity || 1);

        const product = await this.productService.getProductById(productId);
        if (!product) {
            return resp.redirect("/website/products");
        }

        this.cartService.addItem(req.session, product, quantity);
        return resp.redirect("/website/cart");
    }

    public async addPackage(req: HttpRequest, resp: HttpResponse) {
        const packageId = Number(req.body.packageId || req.body.id);
        const quantity = Math.max(1, Number(req.body.quantity || 1));

        if (!Number.isSafeInteger(packageId) || packageId <= 0) {
            return resp.redirect("/website/packages");
        }

        const pkg = await this.packageService.getWebsitePackageById(packageId);
        if (!pkg) {
            return resp.redirect("/website/packages");
        }

        this.cartService.addPackage(req.session, pkg, quantity);
        return resp.redirect("/website/cart");
    }

    public async index(req: HttpRequest, resp: HttpResponse) {
        const cart = req.session.cart || { items: [] };
        let grandTotal = 0;

        for (const item of cart.items) {
            item.itemPrice = Number(item.itemPrice);
            item.quantity = Number(item.quantity);
            item.subtotal = item.itemPrice * item.quantity;
            grandTotal += item.subtotal;
        }

        return resp.view("website/cart/index", {
            page: "cart",
            products: cart.items,
            grandTotal
        });
    }

    public async update(req: HttpRequest, resp: HttpResponse) {
        this.cartService.updateItem(req.session, req.body.id, Number(req.body.quantity));
        return resp.redirect("/website/cart");
    }

    public async remove(req: HttpRequest, resp: HttpResponse) {
        this.cartService.removeItem(req.session, req.body.id);
        return resp.redirect("/website/cart");
    }
}
