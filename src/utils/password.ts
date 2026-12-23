import crypto from "crypto";

export const digestPassword = (password: string, authSecret: string, authSalt: string): string =>
    crypto.createHmac("sha256", authSecret)
        .update(`${password} - ${authSalt}`)
        .digest("hex");
