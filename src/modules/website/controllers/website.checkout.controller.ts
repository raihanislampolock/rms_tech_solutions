import { Controller } from "../../../core/Controller";
import { HttpRequest, HttpResponse } from "../../../core/Types";
import { WebsiteCartService } from "../services/website.cart.service";
import { WebsiteOrderService } from "../services/website.order.service";
import { WebsiteCustomerService } from "../services/website.customer.service";

export class WebsiteCheckoutController extends Controller {

    private cartService: WebsiteCartService;
    private websiteOrderService: WebsiteOrderService;
    private websiteCustomerService: WebsiteCustomerService;

    constructor() {

        super();

        this.cartService =
            this.getService<WebsiteCartService>("WebsiteCartService");
        this.websiteOrderService = this.getService<WebsiteOrderService>("WebsiteOrderService");
        this.websiteCustomerService = this.getService<WebsiteCustomerService>("WebsiteCustomerService");

    }


    public onRegister(): void {

        this.onGet("/website/checkout",[],false, this.index);
        this.onPost("/website/checkout",[],false, this.placeOrder);
        this.onGet("/website/checkout",[],false, this.index);
        this.onPost("/website/checkout",[],false, this.placeOrder);

    }

    public async index( req: HttpRequest,resp: HttpResponse ) {

        try {

            const cart =
                req.session.cart || {
                    items: []
                };

            let grandTotal = 0;

            for (const item of cart.items) {

                item.itemPrice = Number(item.itemPrice);
                item.quantity = Number(item.quantity);
                item.subtotal = item.itemPrice * item.quantity;
                grandTotal += item.subtotal;

            }

            const websiteCustomer = resp.locals.websiteCustomer;
            const customerId = Number(websiteCustomer && websiteCustomer.customerId);
            const customerProfile = Number.isSafeInteger(customerId) && customerId > 0
                ? await this.getCustomerProfile(customerId)
                : null;

            return resp.view(
                "website/checkout/index",
                {

                    page: "checkout",

                    products: cart.items,

                    grandTotal,

                    customerProfile

                }

            );

        } catch (error) {

            console.error("Website checkout page error:", error);
            return resp.status(500).send("Unable to load checkout. Please try again.");

        }

    }

    public async placeOrder(req: HttpRequest,resp: HttpResponse) {

        try {

            const websiteCustomer = resp.locals.websiteCustomer;
            const customerId = Number(websiteCustomer && websiteCustomer.customerId);
            const hasCustomerAccount = Number.isSafeInteger(customerId) && customerId > 0;
            const customerProfile = hasCustomerAccount
                ? await this.getCustomerProfile(customerId)
                : null;
            const customer = hasCustomerAccount
                ? {
                    ...req.body,
                    customerId,
                    customerName: customerProfile
                        ? customerProfile.customerName
                        : websiteCustomer.customerName,
                    email: customerProfile
                        ? customerProfile.email
                        : websiteCustomer.email
                }
                : req.body;

            const order =

                await this.websiteOrderService.createOrder(

                    customer,

                    req.session

                );

            return resp.redirect(

                "/website/order-success/" +

                order.orderNumber

            );

        }

        catch (error) {

            console.error(error);

            return resp.redirect("/website/checkout");

        }

    }

    private async getCustomerProfile(customerId: number) {

        const customer = await this.websiteCustomerService.getById(customerId);

        if (!customer) {
            return null;
        }

        return {
            customerName: customer.customerName,
            email: customer.email || "",
            phone: customer.phone || "",
            company: customer.company || "",
            address: customer.address || "",
            city: customer.city || "",
            country: customer.country || ""
        };

    }

}