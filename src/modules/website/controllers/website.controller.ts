import { Controller } from "../../../core/Controller";
import { NextFunc, HttpRequest, HttpResponse } from "../../../core/Types";
import { WebsiteProductService } from "../services/website.product.service";
import { WebsiteOrderService } from "../services/website.order.service";
import { RmsPackageService } from "../../rms/services/rms.package.service";
import { WebsiteNoticeRepository } from "../repositories/website.notice.repository";

export class WebsiteController extends Controller {

    private websiteProductService: WebsiteProductService;
    private websiteOrderService: WebsiteOrderService;
    private rmsPackageService: RmsPackageService;
    private websiteNoticeRepository: WebsiteNoticeRepository;
    private auth = { private: true, public: false };

    constructor() {
        super();
        this.websiteProductService = this.getService("WebsiteProductService");
        this.websiteOrderService = this.getService("WebsiteOrderService");
        this.rmsPackageService = this.getService("RmsPackageService");
        this.websiteNoticeRepository = this.getService("WebsiteNoticeRepository");
    }

    public onRegister(): void {

        // Website Home
        this.onGet("/", [], this.auth.public, this.home);
        this.onGet("/website/packages", [], this.auth.public, this.packages);
        this.onGet("/website/packages/details/:id", [], this.auth.public, this.packageDetailsById);
        this.onGet("/website/packages/:slug", [], this.auth.public, this.packageDetailsBySlug);
        this.onGet("/website/products/:slug",[],this.auth.public, this.fproductDetails);
        this.onGet("/website/products",[],this.auth.public, this.products);
        this.onGet("/website/products/details/:id", [], this.auth.public, this.productDetails);
        this.onGet("/website/order-success/:orderNumber",[],false, this.orderSuccess);
        this.onGet("/website/track-order", [], false, this.trackOrderPage);
        this.onPost("/website/track-order", [], false, this.trackOrder);
        this.onGet("/website/account", [], false, this.customerAccount);
        this.onGet("/rms/website-products", [], this.auth.private, this.manageWebsiteProducts);
        this.onPost("/rms/website-products/:itemId", [], this.auth.private, this.saveWebsiteProduct);
        this.onGet("/rms/website-notice", [], this.auth.private, this.websiteNotice);
        this.onPost("/rms/website-notice", [], this.auth.private, this.saveWebsiteNotice);

    }

    public async customerAccount(req: HttpRequest, resp: HttpResponse) {

        const customer = resp.locals.websiteCustomer;
        const customerId = Number(customer && customer.customerId);

        if (!Number.isSafeInteger(customerId) || customerId <= 0) {
            return resp.redirect("/website/login");
        }

        try {

            const orders = await this.websiteOrderService.getCustomerOrders(customerId);

            return resp.view("website/account/index", {
                title: "Customer Account | RMS Tech Solutions",
                page: "customer-account",
                customer,
                orders
            });

        } catch (error) {

            console.error("Customer account page error:", error);
            return resp.status(500).send("Unable to load your account. Please try again.");

        }

    }

    public trackOrderPage(req: HttpRequest, resp: HttpResponse) {

        return resp.view("website/track-order/index", {
            title: "Track your order | RMS Tech Solutions",
            page: "track-order",
            orderNumber: String(req.query.orderNumber || ""),
            order: null,
            trackingError: ""
        });

    }

    public async trackOrder(req: HttpRequest, resp: HttpResponse) {

        const orderNumber = String(req.body.orderNumber || "").trim();
        const phone = String(req.body.phone || "").trim();

        if (!orderNumber || !phone) {
            return resp.status(400).view("website/track-order/index", {
                title: "Track your order | RMS Tech Solutions",
                page: "track-order",
                orderNumber,
                order: null,
                trackingError: "Enter both your order number and the phone number used at checkout."
            });
        }

        try {

            const order = await this.websiteOrderService.trackOrder(orderNumber, phone);

            return resp.status(order ? 200 : 404).view("website/track-order/index", {
                title: "Track your order | RMS Tech Solutions",
                page: "track-order",
                orderNumber,
                order,
                trackingError: order
                    ? ""
                    : "We couldn’t find an order matching those details. Check the order number and checkout phone number and try again."
            });

        } catch (error) {

            console.error("Website order tracking error:", error);
            return resp.status(500).view("website/track-order/index", {
                title: "Track your order | RMS Tech Solutions",
                page: "track-order",
                orderNumber,
                order: null,
                trackingError: "We couldn’t check your order right now. Please try again in a moment."
            });

        }

    }

    public async manageWebsiteProducts(req: HttpRequest, resp: HttpResponse) {

        const search = String(req.query.search || "").trim();
        const requestedPage = Number(req.query.page || 1);
        const page = Number.isFinite(requestedPage) && requestedPage > 0
            ? Math.floor(requestedPage)
            : 1;

        try {

            const result = await this.websiteProductService.getManageProducts(search, page, 20);

            return resp.view("rms/website-products/index", {
                title: "Website Products",
                products: result.data,
                pagination: result,
                search,
                saved: req.query.saved === "1",
                error: this.getWebsiteProductError(String(req.query.error || ""))
            });

        } catch (error) {

            console.error("Website product management page error:", error);
            return resp.status(500).send("Unable to load website products. Please try again.");

        }

    }

    public async saveWebsiteProduct(req: HttpRequest, resp: HttpResponse) {

        const itemId = Number(req.params.itemId);
        const search = String(req.body.search || "").trim();
        const requestedPage = Number(req.body.page || 1);
        const page = Number.isFinite(requestedPage) && requestedPage > 0
            ? Math.floor(requestedPage)
            : 1;

        if (!Number.isSafeInteger(itemId) || itemId <= 0) {
            return resp.status(400).send("Invalid ERP item.");
        }

        try {

            await this.websiteProductService.saveWebsiteProduct(
                itemId,
                String(req.body.slug || ""),
                req.body.websiteVisible === "true",
                req.body.featured === "true"
            );

            return resp.redirect(
                `/rms/website-products?search=${encodeURIComponent(search)}&page=${page}&saved=1`
            );

        } catch (error) {

            console.error("Website product settings save error:", error);
            const message = error instanceof Error ? error.message : "";
            const errorCode = message.includes("already in use")
                ? "slug-used"
                : message.includes("must also be visible")
                    ? "featured-hidden"
                    : message.includes("valid product URL")
                        ? "invalid-slug"
                        : "save";

            return resp.redirect(
                `/rms/website-products?search=${encodeURIComponent(search)}&page=${page}&error=${errorCode}`
            );

        }

    }

    public async websiteNotice(req: HttpRequest, resp: HttpResponse) {

        try {
            const notice = await this.websiteNoticeRepository.getCurrentNotice();
            const errorCode = String(req.query.error || "");
            const errors: { [key: string]: string } = {
                empty: "Enter a notice message before enabling the ticker.",
                "too-long": "The notice message must be 500 characters or fewer.",
                save: "The notice could not be saved. Please try again."
            };

            return resp.view("rms/website-notice/index", {
                title: "Website Notice",
                notice: notice || { message: "", enabled: false },
                saved: req.query.saved === "1",
                error: errors[errorCode] || ""
            });
        } catch (error) {
            console.error("Website notice management page error:", error);
            return resp.status(500).send("Unable to load website notice settings. Please try again.");
        }

    }

    public async saveWebsiteNotice(req: HttpRequest, resp: HttpResponse) {

        if (!req.body || typeof req.body.message !== "string") {
            return resp.status(400).send("Enter a notice message.");
        }

        const message = req.body.message.trim();
        const enabled = req.body.enabled === "true";

        if (message.length > 500) {
            return resp.redirect("/rms/website-notice?error=too-long");
        }

        if (enabled && !message) {
            return resp.redirect("/rms/website-notice?error=empty");
        }

        try {
            await this.websiteNoticeRepository.saveNotice(message, enabled);
            return resp.redirect("/rms/website-notice?saved=1");
        } catch (error) {
            console.error("Website notice settings save error:", error);
            return resp.redirect("/rms/website-notice?error=save");
        }

    }

    private getWebsiteProductError(errorCode: string): string {

        const messages: { [key: string]: string } = {
            "slug-used": "That product URL is already in use. Choose a different slug.",
            "featured-hidden": "A featured product must also be visible on the website.",
            "invalid-slug": "Enter a valid product URL slug using letters, numbers, or hyphens.",
            save: "The product settings could not be saved. Please try again."
        };

        return messages[errorCode] || "";

    }

    public async home(req: HttpRequest, resp: HttpResponse, next: NextFunc) {

        try {

            const [featuredProducts, specialPackages] = await Promise.all([
                this.websiteProductService.getFeaturedProducts(),
                this.rmsPackageService.getHomeSpecialPackages().catch(() => [])
            ]);

            return resp.view("website/home/index", {
                title: "RMS Tech Solutions",
                page: "home",
                featuredProducts,
                specialPackages
            });

        } catch (error) {

            console.error("Website Home Error:", error);

            return resp.view("website/home/index", {
                title: "RMS Tech Solutions",
                page: "home",
                featuredProducts: [],
                specialPackages: []
            });

        }

    }

    public async packages(req: HttpRequest, resp: HttpResponse) {

        try {
            const search = String(req.query.search || "").trim();
            const page = Math.max(1, Number(req.query.page || 1));

            const result = await this.rmsPackageService.getWebsitePackages(search, page, 12);

            return resp.view("website/packages/index", {
                title: "Special Packages | RMS Tech Solutions",
                page: "packages",
                packages: result.data,
                pagination: result,
                filters: { search }
            });
        } catch (error) {
            console.error("Website Packages Error:", error);
            return resp.view("website/packages/index", {
                title: "Special Packages | RMS Tech Solutions",
                page: "packages",
                packages: [],
                pagination: { currentPage: 1, totalPages: 0, total: 0 },
                filters: { search: "" }
            });
        }

    }

    public async packageDetailsBySlug(req: HttpRequest, resp: HttpResponse) {

        try {
            const pkg = await this.rmsPackageService.getWebsitePackageBySlug(req.params.slug);
            if (!pkg) {
                return resp.redirect("/website/packages");
            }
            return resp.view("website/packages/details", {
                title: `${pkg.packageName} | Special Package`,
                page: "packages",
                pkg
            });
        } catch (error) {
            console.error("Package Details Slug Error:", error);
            return resp.redirect("/website/packages");
        }

    }

    public async packageDetailsById(req: HttpRequest, resp: HttpResponse) {

        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return resp.redirect("/website/packages");
        }

        try {
            const pkg = await this.rmsPackageService.getWebsitePackageById(id);
            if (!pkg) {
                return resp.redirect("/website/packages");
            }
            return resp.view("website/packages/details", {
                title: `${pkg.packageName} | Special Package`,
                page: "packages",
                pkg
            });
        } catch (error) {
            console.error("Package Details ID Error:", error);
            return resp.redirect("/website/packages");
        }

    }

    public async fproductDetails( req: HttpRequest, resp: HttpResponse) {

        const product =
            await this.websiteProductService.getProductBySlug(
                req.params.slug
            );

        if (!product) {

            return resp.status(404).render("404");

        }

        return resp.view(
            "website/products/details",
            {
                page: "products",
                product
            }
           );

    }

    public async products( req: HttpRequest, resp: HttpResponse, next: NextFunc ) {

        try {

            const search = String(req.query.search || "");
            const category = String(req.query.category || "");
            const page = Number(req.query.page || 1);

            const result = await this.websiteProductService.getProducts(
                search,
                category,
                page,
                12
            );

            return resp.view("website/products/index", {

                title: "Products",

                page: "products",

                products: result.data,

                pagination: result,

                filters: {
                    search,
                    category
                }

            });

        } catch (error) {

            console.error(error);

            return resp.view("website/products/index", {

                title: "Products",

                page: "products",

                products: [],

                pagination: {
                    currentPage: 1,
                    totalPages: 0
                },

                filters: {
                    search: "",
                    category: ""
                }

            });

        }

    }

    public async productDetails(req: HttpRequest, resp: HttpResponse) {

        const id = Number(req.params.id);

        if (isNaN(id)) {
            return resp.status(400).send("Invalid product id");
        }

        const product = await this.websiteProductService.getProductById(id);

        if (!product) {
            return resp.redirect("/website/products");
        }

        return resp.view("website/products/details", {
            page: "products",
            product
        });
    }

    public async orderSuccess(req: HttpRequest,resp: HttpResponse) {

        return resp.view(

            "website/order-success/index",

            {

                page: "order-success",

                orderNumber:

                    req.params.orderNumber

            }

        );

    }

}