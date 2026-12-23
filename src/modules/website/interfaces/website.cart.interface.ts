export interface ICartItem {
    id?: string | number;
    productId?: number;
    type?: string;
    packageId?: number;
    itemName?: string;
    itemModel?: string;
    itemPrice?: number;
    files?: string;
    packageItems?: any[];
    quantity: number;
}

export interface ICart {
    items: ICartItem[];
}
