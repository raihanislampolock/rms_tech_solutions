import { HttpRequest, HttpResponse, NextFunc } from '../core/Types';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import { Config } from '../core/Config';
import { IUserToken } from '../core/IUserProvider';

const APP_CONFIG = new Config(JSON.parse(fs.readFileSync('config.json').toString()));

export function userContext(req: HttpRequest, res: HttpResponse, next: NextFunc): void {
    const cartItems = req.session && req.session.cart && Array.isArray(req.session.cart.items)
        ? req.session.cart.items
        : [];

    res.locals.cartItemCount = cartItems.reduce(
        (count: number, item: any) => count + Number(item.quantity),
        0
    );
    res.locals.cartTotal = cartItems.reduce(
        (total: number, item: any) => total + Number(item.itemPrice) * Number(item.quantity),
        0
    );

    const token = req.cookies?.auth_token;

    if (token) {
        try {
            const decoded = jwt.verify(token, APP_CONFIG.authSecret) as IUserToken;
            res.locals.user = decoded; // for views like p #{user.username}
            req.user = decoded;        // for controllers
        } catch (err) {
            console.error('Invalid token:', err);
            res.locals.user = null;
            req.user = null;
        }
    } else {
        res.locals.user = null;
        req.user = null;
    }

    const websiteToken = req.cookies?.website_token;
    if (websiteToken) {
        try {
            const customer = jwt.verify(
                websiteToken,
                APP_CONFIG.authSecret
            ) as { customerId: number; customerName: string; email: string };

            if (typeof customer.customerName === "string" && typeof customer.email === "string") {
                res.locals.websiteCustomer = customer;
            } else {
                res.clearCookie("website_token", { path: "/" });
                res.locals.websiteCustomer = null;
            }
        } catch (err) {
            res.clearCookie("website_token", { path: "/" });
            res.locals.websiteCustomer = null;
        }
    } else {
        res.locals.websiteCustomer = null;
    }

    next();
}
