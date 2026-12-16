import { Config } from "../../../core/Config";
import fs from "fs";
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
    IRmsInvoice,
    IRmsInvoiceItem,
    IRmsInvoiceRepository
} from "../interfaces/rms.invoice.interface";
import { AppDataSource } from "../../../init";

const APP_CONFIG: Config = new Config(
    JSON.parse(fs.readFileSync("config.json").toString())
);

export class RmsInvoiceService {
    private rmsInvoiceRepository: IRmsInvoiceRepository;

    constructor(rmsInvoiceRepository: IRmsInvoiceRepository) {
        this.rmsInvoiceRepository = rmsInvoiceRepository;
    }

    // ✅ CREATE
    public async create(data: Partial<IRmsInvoice>): Promise<IRmsInvoice> {
        try {
            return await this.rmsInvoiceRepository.create(data);
        } catch (error) {
            console.error("Error in create invoice service:", error);
            throw error;
        }
    }

    // ✅ GET ALL
    public async getAll(
        searchStr: string,
        page: number,
        limit: number
    ): Promise<{
        data: IRmsInvoice[];
        total: number;
        totalPages: number;
        currentPage: number;
    }> {
        try {
            return await this.rmsInvoiceRepository.getAll(searchStr, page, limit);
        } catch (error) {
            console.error("Error fetching invoice list:", error);
            throw new Error("Failed to fetch invoices");
        }
    }

    // ✅ EDIT
    public async edit(id: number): Promise<IRmsInvoice | null> {
        try {
            const record = await this.rmsInvoiceRepository.edit(id);
            if (!record) {
                return null;
            }
            return record;
        } catch (error) {
            console.error("Error fetching invoice:", error);
            throw new Error("Failed to fetch invoice");
        }
    }

    // ✅ UPDATE
    public async update(
        id: number,
        data: Partial<IRmsInvoice>,
        items: IRmsInvoiceItem[]
    ): Promise<any> {
        try {
            return await this.rmsInvoiceRepository.update(id, data, items);
        } catch (error) {
            console.error("Error updating invoice:", error);
            throw error;
        }
    }

    public async getQuotationForInvoice(refNumber: string): Promise<any> {
        const quotationData = await this.rmsInvoiceRepository.getDataByQuotationId(refNumber);

        if (!quotationData.length) {
            throw new Error("Quotation not found");
        }

        const firstRow = quotationData[0];

        return {
            quotationId: firstRow.id,
            invoiceNumber: await this.generateInvoiceNumber(firstRow.invoiceNumber),
            refNumber: firstRow.refNumber,
            companyName: firstRow.companyName,
            companyEmail: firstRow.companyEmail,
            subject: firstRow.subject,
            discriptions: firstRow.discriptions,
            items: quotationData.map((item: any) => ({
                itemId: item.itemId,
                itemName: item.itemName,
                itemType: item.itemType,
                itemModel: item.itemModel,
                itemConfigurations: item.itemConfigurations,
                warranty: item.warranty || "",
                unitPrice: item.itemPrice,
                quotationQuantity: Number(item.quarterly || 0),
                availableStock: Number(item.availableStock || 0),
                notes: ''
            }))
        };
    }

    // ✅ CREATE FROM CHALLAN
    public async createFromChallan(challanNumber: string): Promise<any> {
        const challanData = await this.rmsInvoiceRepository.getDataByChallanNumber(challanNumber);

        if (!challanData.length) {
            throw new Error("Challan not found or not delivered");
        }

        const firstRow = challanData[0];

        return {
            challanId: firstRow.id,
            invoiceNumber: await this.generateInvoiceNumber(firstRow.invoiceNumber),
            challanNumber: firstRow.challanNumber,
            companyName: firstRow.companyName,
            companyEmail: firstRow.companyEmail,
            subject: firstRow.subject,
            discriptions: firstRow.discriptions,
            items: challanData.map((item: any) => ({
                itemId: item.itemId,
                itemName: item.itemName,
                itemType: item.itemType,
                itemModel: item.itemModel,
                itemConfigurations: item.itemConfigurations,
                warranty: item.warranty || "",
                unitPrice: item.itemPrice,
                deliveredQuantity: Number(item.deliveredQuantity || 0),
                availableStock: Number(item.availableStock || 0),
                serialNumbers: item.serialNumbers || [],
                notes: ''
            }))
        };
    }

    public async getAvailableSerialNumbers(
        itemId: number,
        companyName: string,
        challanId?: number,
        invoiceId?: number
    ): Promise<string[]> {
        return this.rmsInvoiceRepository.getAvailableSerialNumbers(
            itemId,
            companyName,
            challanId,
            invoiceId
        );
    }

    // ✅ GENERATE INVOICE NUMBER
    public async generateInvoiceNumber(companyName: string): Promise<string> {
        const companyCode = companyName?.substring(0, 2).toUpperCase() || "XX";

        const refResult = await AppDataSource.query(`
            SELECT
            CONCAT(
                'INV/',
                TO_CHAR(NOW(), 'YYYYMM'),
                '/',
                $1::text,
                '-',
                LPAD(nextval('rms_invoice_seq')::text, 3, '0')
            ) AS "invoiceNumber"
        `, [companyCode]);

        return refResult[0].invoiceNumber;
    }

    // ✅ GET ITEM DROPDOWN
    public async getItemDropdown(): Promise<any[]> {
        try {
            const query = `
                SELECT
                    i.id,
                    i."itemName",
                    i."itemPrice",
                    i."itemModel",
                    i."itemType",
                    i."itemConfigurations",
                    i.warranty,
                    COALESCE(serial_stock."availableStock", 0) AS "availableStock",
                    CONCAT(
                        i."itemName",' | Model: ',
                        COALESCE(i."itemModel",''),' | Available: ',
                        COALESCE(serial_stock."availableStock", 0)
                    ) AS label
                FROM public.rms_items i
                LEFT JOIN (
                    SELECT "itemId", COUNT(*)::int AS "availableStock"
                    FROM public.rms_serial_numbers
                    WHERE status = 'IN_STOCK'
                    GROUP BY "itemId"
                ) serial_stock ON serial_stock."itemId" = i.id
                WHERE COALESCE(serial_stock."availableStock", 0) > 0
                ORDER BY i."itemName";
            `;

            return await AppDataSource.query(query);
        } catch (error) {
            console.error("Error loading invoice dropdown:", error);
            throw new Error("Failed to load dropdown");
        }
    }

   public async generatePdf(id: number): Promise<{ pdfBuffer: Buffer }> {
        try {
            const invoice = await this.edit(id);
            if (!invoice) {
                throw new Error("Invoice not found");
            }

            const items = invoice.items || [];
            const pdfDoc = await PDFDocument.create();

            // =====================================
            // FONTS
            // =====================================
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

            // =====================================
            // BRANDING IMAGES
            // =====================================
            const headerImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/header.png")
            );
            const footerImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/footer.png")
            );
            const sealImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/sillrms.png")
            );
            const signatureImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/masud.png")
            );

            // =====================================
            // PAGE CONFIGURATION
            // =====================================
            const pageWidth = 595.28;
            const pageHeight = 841.89;
            const margin = 40;
            const contentWidth = pageWidth - margin * 2;

            const HEADER_HEIGHT = 85;
            const FOOTER_HEIGHT = 45;
            const TOP_START = pageHeight - HEADER_HEIGHT - 22;
            const BOTTOM_LIMIT = FOOTER_HEIGHT + 16;
            const SUMMARY_AND_SIG_RESERVED = 215;

            // =====================================
            // BRAND COLORS
            // =====================================
            const brandDark = rgb(0.16, 0.08, 0.04);
            const brandGold = rgb(1.0, 0.753, 0.0);
            const brandGoldSoft = rgb(1.0, 0.973, 0.89);

            const textPrimary = rgb(0.12, 0.13, 0.16);
            const textMuted = rgb(0.42, 0.45, 0.50);
            const borderColor = rgb(0.76, 0.78, 0.82);
            const borderDark = rgb(0.32, 0.34, 0.38);
            const zebraBg = rgb(0.975, 0.98, 0.99);

            let page = pdfDoc.addPage([pageWidth, pageHeight]);
            let yPosition = TOP_START;

            // =====================================
            // HELPERS
            // =====================================
            const cleanText = (value: any): string => {
                return String(value ?? "")
                    .replace(/&bull;/gi, "-")
                    .replace(/&nbsp;/gi, " ")
                    .replace(/&amp;/gi, "&")
                    .replace(/&quot;/gi, '"')
                    .replace(/&#39;/gi, "'")
                    .replace(/<br\s*\/?>/gi, "\n")
                    .replace(/<\/p>/gi, "\n")
                    .replace(/<p[^>]*>/gi, "")
                    .replace(/<[^>]+>/g, "")
                    .replace(/\r\n/g, "\n")
                    .replace(/\r/g, "\n")
                    .replace(/\t/g, " ")
                    .replace(/[^\x20-\x7E\n]/g, "")
                    .replace(/[ ]{2,}/g, " ")
                    .trim();
            };

            const wrapText = (
                value: string,
                maxWidth: number,
                pdfFont: any,
                fontSize: number
            ): string[] => {
                const safeText = cleanText(value);
                if (!safeText) return [];

                const paragraphs = safeText.split("\n");
                const lines: string[] = [];

                for (const paragraph of paragraphs) {
                    const words = paragraph.split(/\s+/).filter(Boolean);
                    let currentLine = "";

                    for (const word of words) {
                        const candidate = currentLine ? `${currentLine} ${word}` : word;
                        if (pdfFont.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
                            currentLine = candidate;
                        } else {
                            if (currentLine) lines.push(currentLine);
                            currentLine = word;
                        }
                    }
                    if (currentLine) lines.push(currentLine);
                }
                return lines;
            };

            const drawRightAlignedText = (
                text: string,
                rightX: number,
                yPos: number,
                size: number,
                pdfFont: any,
                color = textPrimary
            ) => {
                const textWidth = pdfFont.widthOfTextAtSize(text, size);
                page.drawText(text, {
                    x: rightX - textWidth,
                    y: yPos,
                    size,
                    font: pdfFont,
                    color
                });
            };

            const drawCenteredText = (
                text: string,
                centerX: number,
                yPos: number,
                size: number,
                pdfFont: any,
                color = textPrimary
            ) => {
                const textWidth = pdfFont.widthOfTextAtSize(text, size);
                page.drawText(text, {
                    x: centerX - textWidth / 2,
                    y: yPos,
                    size,
                    font: pdfFont,
                    color
                });
            };

            const formatDate = (rawDate: any): string => {
                const date = rawDate ? new Date(rawDate) : new Date();
                if (isNaN(date.getTime())) {
                    return new Date().toLocaleDateString("en-GB").replace(/\//g, "-");
                }
                const day = String(date.getDate()).padStart(2, "0");
                const month = String(date.getMonth() + 1).padStart(2, "0");
                const year = date.getFullYear();
                return `${day}-${month}-${year}`;
            };

            const drawHeaderFooter = (targetPage: any = page) => {
                targetPage.drawImage(headerImage, {
                    x: 0,
                    y: pageHeight - HEADER_HEIGHT,
                    width: pageWidth,
                    height: HEADER_HEIGHT
                });
                targetPage.drawImage(footerImage, {
                    x: 0,
                    y: 0,
                    width: pageWidth,
                    height: FOOTER_HEIGHT
                });
            };

            const addNewPage = () => {
                page = pdfDoc.addPage([pageWidth, pageHeight]);
                drawHeaderFooter(page);
                yPosition = TOP_START;
                return page;
            };

            // =====================================
            // TABLE CONFIGURATION
            // =====================================
            // SL.No | Item Description | Qty | Unit Price | Discount | Total
            const cols = [40, 215.28, 50, 70, 70, 70];
            const colStarts: number[] = [];
            let curX = margin;
            for (const w of cols) {
                colStarts.push(curX);
                curX += w;
            }
            const tableWidth = contentWidth;

            const drawRowGrid = (
                topY: number,
                rowHeight: number,
                bgColor?: any,
                lineColor = borderColor
            ) => {
                const bottomY = topY - rowHeight;
                if (bgColor) {
                    page.drawRectangle({
                        x: margin,
                        y: bottomY,
                        width: tableWidth,
                        height: rowHeight,
                        color: bgColor
                    });
                }

                page.drawLine({
                    start: { x: margin, y: topY },
                    end: { x: margin + tableWidth, y: topY },
                    thickness: 0.75,
                    color: lineColor
                });

                page.drawLine({
                    start: { x: margin, y: bottomY },
                    end: { x: margin + tableWidth, y: bottomY },
                    thickness: 0.75,
                    color: lineColor
                });

                let xPos = margin;
                for (let i = 0; i <= cols.length; i++) {
                    page.drawLine({
                        start: { x: xPos, y: topY },
                        end: { x: xPos, y: bottomY },
                        thickness: 0.75,
                        color: lineColor
                    });
                    if (i < cols.length) xPos += cols[i];
                }
            };

            const drawTableHeader = () => {
                const headerH = 25;
                if (yPosition - headerH < BOTTOM_LIMIT + 20) {
                    addNewPage();
                }

                const topY = yPosition;
                const bottomY = topY - headerH;

                page.drawRectangle({
                    x: margin,
                    y: bottomY,
                    width: tableWidth,
                    height: headerH,
                    color: brandGold
                });

                drawRowGrid(topY, headerH, undefined, borderDark);

                const textY = bottomY + (headerH - 8.5) / 2 + 0.5;
                drawCenteredText("SL.No", colStarts[0] + cols[0] / 2, textY, 8.5, fontBold, brandDark);
                page.drawText("Item Description", {
                    x: colStarts[1] + 7,
                    y: textY,
                    size: 8.5,
                    font: fontBold,
                    color: brandDark
                });
                drawCenteredText("Qty", colStarts[2] + cols[2] / 2, textY, 8.5, fontBold, brandDark);
                drawRightAlignedText("Unit Price", colStarts[3] + cols[3] - 6, textY, 8.5, fontBold, brandDark);
                drawRightAlignedText("Discount", colStarts[4] + cols[4] - 6, textY, 8.5, fontBold, brandDark);
                drawRightAlignedText("Total", colStarts[5] + cols[5] - 6, textY, 8.5, fontBold, brandDark);

                yPosition = bottomY;
            };

            // =====================================
            // HEADER & INVOICE METADATA CARD
            // =====================================
            drawHeaderFooter(page);

            page.drawText("INVOICE", {
                x: margin,
                y: yPosition,
                size: 17,
                font: fontBold,
                color: brandDark
            });

            yPosition -= 9;
            page.drawLine({
                start: { x: margin, y: yPosition },
                end: { x: pageWidth - margin, y: yPosition },
                thickness: 1.5,
                color: brandGold
            });

            yPosition -= 18;

            const cardHeight = 82;
            const cardBottom = yPosition - cardHeight;

            page.drawRectangle({
                x: margin,
                y: cardBottom,
                width: tableWidth,
                height: cardHeight,
                color: brandGoldSoft,
                borderColor,
                borderWidth: 0.75
            });

            // Left: BILL TO
            page.drawText("BILL TO", {
                x: margin + 12,
                y: cardBottom + 62,
                size: 8,
                font: fontBold,
                color: textMuted
            });
            page.drawText(cleanText(invoice.companyName || "N/A"), {
                x: margin + 12,
                y: cardBottom + 44,
                size: 10.5,
                font: fontBold,
                color: brandDark
            });
            page.drawText(cleanText(invoice.companyEmail || "N/A"), {
                x: margin + 12,
                y: cardBottom + 27,
                size: 8.5,
                font,
                color: textPrimary
            });

            // Right: Invoice No & Date
            const rightLabelX = margin + 315;
            const rightValX = pageWidth - margin - 12;

            page.drawText("Invoice No:", {
                x: rightLabelX,
                y: cardBottom + 54,
                size: 9,
                font: fontBold,
                color: brandDark
            });
            drawRightAlignedText(
                cleanText(invoice.invoiceNumber || "N/A"),
                rightValX,
                cardBottom + 54,
                9,
                font,
                textPrimary
            );

            page.drawText("Date:", {
                x: rightLabelX,
                y: cardBottom + 33,
                size: 9,
                font: fontBold,
                color: brandDark
            });
            drawRightAlignedText(
                formatDate((invoice as any).createdAt || (invoice as any).created_at),
                rightValX,
                cardBottom + 33,
                9,
                font,
                textPrimary
            );

            yPosition = cardBottom - 20;

            // =====================================
            // ITEMS TABLE
            // =====================================
            drawTableHeader();

            let subtotal = 0;
            let itemDiscountTotal = 0;

            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const qty = Number(item.quantity || 0);
                const unit = Number(item.unitPrice || 0);
                const total = Number(item.totalPrice ?? qty * unit);
                const discount = Number(item.itemDiscountAmount || 0);
                const lineTotal = total;

                subtotal += total;
                itemDiscountTotal += discount;

                const descParts = [
                    cleanText(item.itemName || ""),
                    item.itemModel ? `Model: ${cleanText(item.itemModel)}` : "",
                    item.warranty ? `Warranty: ${cleanText(item.warranty)}` : "",
                    Array.isArray(item.serialNumbers) && item.serialNumbers.length
                        ? `SN: ${item.serialNumbers.map((serialNumber: unknown) => cleanText(serialNumber)).join(", ")}`
                        : ""
                ].filter(Boolean);

                const itemLines = wrapText(
                    descParts.join(" | "),
                    cols[1] - 14,
                    font,
                    8.5
                );

                const lineHeight = 12;
                const rowHeight = Math.max(itemLines.length * lineHeight + 12, 28);

                if (yPosition - rowHeight < BOTTOM_LIMIT + 20) {
                    addNewPage();
                    drawTableHeader();
                }

                const topY = yPosition;
                const bottomY = topY - rowHeight;
                const rowBg = i % 2 === 1 ? zebraBg : undefined;

                drawRowGrid(topY, rowHeight, rowBg, borderColor);

                const centerY = bottomY + (rowHeight - 8.5) / 2 + 0.5;
                drawCenteredText(String(i + 1).padStart(2, "0"), colStarts[0] + cols[0] / 2, centerY, 8.5, font, textPrimary);

                const blockH = itemLines.length * lineHeight;
                const startDescY = bottomY + (rowHeight - blockH) / 2 + (itemLines.length - 1) * lineHeight + 0.5;
                itemLines.forEach((line, idx) => {
                    page.drawText(line, {
                        x: colStarts[1] + 7,
                        y: startDescY - idx * lineHeight,
                        size: 8.5,
                        font,
                        color: textPrimary
                    });
                });

                drawCenteredText(String(qty), colStarts[2] + cols[2] / 2, centerY, 8.5, font, textPrimary);
                drawRightAlignedText(unit.toFixed(2), colStarts[3] + cols[3] - 6, centerY, 8.5, font, textPrimary);
                drawRightAlignedText(discount.toFixed(2), colStarts[4] + cols[4] - 6, centerY, 8.5, font, textPrimary);
                drawRightAlignedText(lineTotal.toFixed(2), colStarts[5] + cols[5] - 6, centerY, 8.5, fontBold, textPrimary);

                yPosition = bottomY;
            }

            // =====================================
            // SUMMARY & SIGNATURES
            // =====================================
            const overallDiscount = Number(invoice.discountAmount || 0);
            const vatAmount = Number(invoice.vatAmount || 0);
            const aitAmount = Number(invoice.aitAmount || 0);
            const legacyTax = !invoice.vatEnabled && !invoice.aitEnabled
                ? Number(invoice.taxAmount || 0)
                : 0;
            const tax = vatAmount + aitAmount + legacyTax;
            const grandTotal = subtotal - overallDiscount + tax;

            if (yPosition - SUMMARY_AND_SIG_RESERVED < BOTTOM_LIMIT) {
                addNewPage();
            }

            yPosition -= 18;
            const summaryBoxWidth = 225;
            const summaryX = pageWidth - margin - summaryBoxWidth;
            const summaryRightX = pageWidth - margin - 10;

            const drawSummaryRow = (label: string, amount: number, isGrand = false) => {
                const size = isGrand ? 10.5 : 9;
                const f = isGrand ? fontBold : font;
                const color = isGrand ? brandDark : textPrimary;

                if (isGrand) {
                    page.drawRectangle({
                        x: summaryX,
                        y: yPosition - 5,
                        width: summaryBoxWidth,
                        height: 22,
                        color: brandGoldSoft,
                        borderColor: borderDark,
                        borderWidth: 0.75
                    });
                }

                page.drawText(label, {
                    x: summaryX + 10,
                    y: yPosition + (isGrand ? 2 : 0),
                    size,
                    font: f,
                    color
                });

                drawRightAlignedText(
                    amount.toFixed(2),
                    summaryRightX,
                    yPosition + (isGrand ? 2 : 0),
                    size,
                    f,
                    color
                );

                yPosition -= isGrand ? 26 : 16;
            };

            drawSummaryRow("Subtotal", subtotal);
            drawSummaryRow("Overall Discount", -overallDiscount);
            if (invoice.vatEnabled) drawSummaryRow("VAT (10%)", vatAmount);
            if (invoice.aitEnabled) drawSummaryRow("AIT (5%)", aitAmount);
            if (!invoice.vatEnabled && !invoice.aitEnabled && Number(invoice.taxAmount || 0) > 0) {
                drawSummaryRow("Tax", Number(invoice.taxAmount));
            }

            page.drawLine({
                start: { x: summaryX, y: yPosition + 8 },
                end: { x: pageWidth - margin, y: yPosition + 8 },
                thickness: 0.75,
                color: borderDark
            });
            yPosition -= 4;

            drawSummaryRow("GRAND TOTAL", grandTotal, true);

            // Signature Section
            const sigY = 108;
            const sigLineWidth = 155;
            const leftSignX = margin;
            const rightSignX = pageWidth - margin - sigLineWidth;

            page.drawLine({
                start: { x: leftSignX, y: sigY },
                end: { x: leftSignX + sigLineWidth, y: sigY },
                thickness: 0.75,
                color: borderColor
            });
            page.drawText("Prepared By", {
                x: leftSignX,
                y: sigY - 14,
                size: 9,
                font: fontBold,
                color: textPrimary
            });
            page.drawText(cleanText(invoice.username || "System User"), {
                x: leftSignX,
                y: sigY - 27,
                size: 8.5,
                font,
                color: textMuted
            });

            const sigDims = signatureImage.scaleToFit(85, 34);
            const sealDims = sealImage.scaleToFit(48, 48);

            page.drawImage(signatureImage, {
                x: rightSignX,
                y: sigY + 5,
                width: sigDims.width,
                height: sigDims.height
            });

            page.drawImage(sealImage, {
                x: rightSignX + 95,
                y: sigY + 3,
                width: sealDims.width,
                height: sealDims.height
            });

            page.drawLine({
                start: { x: rightSignX, y: sigY },
                end: { x: rightSignX + sigLineWidth, y: sigY },
                thickness: 0.75,
                color: borderColor
            });
            page.drawText("Authorized Signature", {
                x: rightSignX,
                y: sigY - 14,
                size: 9,
                font: fontBold,
                color: textPrimary
            });
            page.drawText("RMS Tech Solutions", {
                x: rightSignX,
                y: sigY - 27,
                size: 8.5,
                font,
                color: textMuted
            });

            // =====================================
            // PAGE NUMBERS
            // =====================================
            const allPages = pdfDoc.getPages();
            const totalPages = allPages.length;

            allPages.forEach((targetPage: any, index: number) => {
                const label = `Page ${index + 1} of ${totalPages}`;
                const labelW = font.widthOfTextAtSize(label, 7.5);
                targetPage.drawText(label, {
                    x: pageWidth - margin - labelW,
                    y: FOOTER_HEIGHT + 5,
                    size: 7.5,
                    font,
                    color: textMuted
                });
            });

            const pdfBytes = await pdfDoc.save();
            return { pdfBuffer: Buffer.from(pdfBytes) };
        } catch (error) {
            console.error("Invoice PDF Error:", error);
            throw new Error("Failed to generate invoice PDF");
        }
    }

    // Helper method to get items with details
    private async getItemsWithDetails(items: IRmsInvoiceItem[]): Promise<any[]> {
        if (!items.length) return [];

        const itemIds = items.map(item => item.itemId);
        const query = `
            SELECT
                i.id,
                i."itemName",
                i."itemPrice",
                i."itemModel",
                i."itemConfigurations",
                i.warranty
            FROM public.rms_items i
            WHERE i.id = ANY($1)
        `;

        const itemDetails = await AppDataSource.query(query, [itemIds]);

        return items.map(item => {
            const detail = itemDetails.find((d: any) => d.id === item.itemId);
            return {
                ...item,
                ...detail,
                warranty: item.warranty !== undefined && item.warranty !== null
                    ? item.warranty
                    : detail?.warranty || ""
            };
        });
    }
}