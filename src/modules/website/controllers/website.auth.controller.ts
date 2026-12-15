import { Controller } from "../../../core/Controller";
import { HttpRequest, HttpResponse } from "../../../core/Types";
import { WebsiteAuthService } from "../services/website.auth.service";

export class WebsiteAuthController extends Controller {

    private websiteAuthService: WebsiteAuthService;

    private auth = {
        private: false,
        public: true
    };

    constructor() {

        super();

        this.websiteAuthService =
            this.getService(
                "WebsiteAuthService"
            );

    }

    public onRegister(): void {

        // Pages
        this.onGet("/website/login", [], this.auth.public, this.loginView);
        this.onPost("/website/login", [], this.auth.public, this.login);
        this.onGet("/website/register", [], this.auth.public, this.registerView);
        this.onPost("/website/register", [], this.auth.public, this.register);
        this.onGet("/website/logout", [], this.auth.public, this.logout);

    }

    public registerView(
        req: HttpRequest,
        resp: HttpResponse
    ) {

        return resp.view(
            "website/auth/register",
            {
                page: "register"
            }
        );

    }

    public loginView(
        req: HttpRequest,
        resp: HttpResponse
    ) {

        if (resp.locals.websiteCustomer) {
            return resp.redirect("/website/account");
        }

        return resp.view(
            "website/auth/login",
            {
                page: "login"
            }
        );

    }

    // public loginView(
    //     req: HttpRequest,
    //     resp: HttpResponse
    // ) {
    //     return resp.send("Website Login Works");
    // }

    public async register(
        req: HttpRequest,
        resp: HttpResponse
    ) {

        try {

            await this.websiteAuthService.register(req.body);

            return resp.json({

                status: true,

                message: "Registration successful.",

            });

        }

        catch (error) {

            return resp.json({

                status: false,

                message:
                    error instanceof Error
                        ? error.message
                        : "Registration failed."

            });

        }

    }

    public async login(
        req: HttpRequest,
        resp: HttpResponse
    ) {

        try {

            const login =
                await this.websiteAuthService.login(

                    req.body.email,

                    req.body.password

                );

            resp.cookie("website_token", login.token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
                path: "/",
                maxAge: 24 * 60 * 60 * 1000
            });

            return resp.json({

                status: true,

                message: "Login successful.",

                customer: login.customer

            });

        }

        catch (error) {

            return resp.json({

                status: false,

                message:
                    error instanceof Error
                        ? error.message
                        : "Login failed."

            });

        }

    }

    public logout(
        req: HttpRequest,
        resp: HttpResponse
    ) {

        resp.clearCookie("website_token", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/"
        });

        return resp.redirect("/");

    }

}