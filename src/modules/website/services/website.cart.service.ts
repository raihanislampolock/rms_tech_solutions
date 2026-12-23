import { ICart } from "../interfaces/website.cart.interface";

export class WebsiteCartService {

    private getCart(session: any): ICart {
        if (!session.cart) {
            session.cart = { items: [] };
        }
        return session.cart;
    }

    public addItem(
        session: any,
        product: any,
        quantity: number
    ) {
        const cart = this.getCart(session);
        const existing = cart.items.find(
            (x: any) => String(x.id) === String(product.id)
        );

        if (existing) {
            existing.quantity += quantity;
        } else {
            cart.items.push({
                id: product.id,
                type: "product",
                itemName: product.itemName,
                itemModel: product.itemModel,
                itemPrice: Number(product.itemPrice),
                files: product.files,
                quantity
            });
        }
    }

    public addPackage(
        session: any,
        pkg: any,
        quantity: number
    ) {
        const cart = this.getCart(session);
        const cartId = `pkg-${pkg.id}`;
        const existing = cart.items.find(
            (x: any) => String(x.id) === cartId
        );

        if (existing) {
            existing.quantity += quantity;
            existing.itemPrice = Number(pkg.totalPrice);
            existing.packageItems = pkg.items;
        } else {
            cart.items.push({
                id: cartId,
                type: "package",
                packageId: pkg.id,
                itemName: pkg.packageName,
                itemModel: `Special Package (${(pkg.items || []).length} Items)`,
                itemPrice: Number(pkg.totalPrice),
                files: pkg.imageUrl,
                packageItems: pkg.items || [],
                quantity
            });
        }
    }

    public updateItem(session: any, productId: string | number, quantity: number) {
        if (!session.cart) {
            return;
        }

        const item = session.cart.items.find(
            (x: any) => String(x.id) === String(productId)
        );

        if (!item) {
            return;
        }

        if (quantity <= 0) {
            session.cart.items = session.cart.items.filter(
                (x: any) => String(x.id) !== String(productId)
            );
            return;
        }

        item.quantity = quantity;
    }

    public removeItem(session: any, productId: string | number) {
        if (!session.cart) {
            return;
        }

        session.cart.items = session.cart.items.filter(
            (x: any) => String(x.id) !== String(productId)
        );
    }

}
