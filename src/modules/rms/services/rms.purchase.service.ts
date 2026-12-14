import { Config } from "../../../core/Config";
import fs from "fs";
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { IRmsPurchase, IRmsPurchaseItem, IRmsPurchaseRepository } from "../interfaces/rms.purchase.interface";
import { AppDataSource } from "../../../init";
import { RmsPurchaseRepository } from "../repositories/rms.purchase.repository";

export class RmsPurchaseService {
    private rmsPurchaseRepository: RmsPurchaseRepository;

    constructor(rmsPurchaseRepository: IRmsPurchaseRepository) {
         this.rmsPurchaseRepository = new RmsPurchaseRepository();
    }

    // ===============================
    // ✅ CREATE
    // ===============================
    public async create(data: Partial<IRmsPurchase>): Promise<IRmsPurchase> {
        try {

            // ✅ VALIDATION (important)
            if (!data.purchaseNumber) {
                throw new Error("Purchase number is required");
            }

            if (!data.items || data.items.length === 0) {
                throw new Error("At least one item is required");
            }

            // 👉 Now TypeScript knows it's safe
            return await this.rmsPurchaseRepository.create(data as IRmsPurchase);

        } catch (error) {
            console.error("Create Purchase Error:", error);
            throw error;
        }
    }

    // ===============================
    // ✅ GET ALL
    // ===============================
    public async getAll(
        searchStr: string,
        page: number,
        limit: number
    ) {
        try {
            return await this.rmsPurchaseRepository.getAll(searchStr, page, limit);
        } catch (error) {
            console.error("Fetch Purchase Error:", error);
            throw new Error("Failed to fetch purchases");
        }
    }

    // ===============================
    // ✅ EDIT
    // ===============================
    public async edit(id: number): Promise<IRmsPurchase | null> {
        try {
            return await this.rmsPurchaseRepository.edit(id);
        } catch (error) {
            console.error("Edit Purchase Error:", error);
            throw new Error("Failed to fetch purchase");
        }
    }

    // ===============================
    // 🔥 UPDATE (REPO HANDLES STOCK)
    // ===============================
    public async update(
        id: number,
        data: Partial<IRmsPurchase>,
        items: IRmsPurchaseItem[]
    ): Promise<any> {
        try {

            // 🔥 Merge items into data (important)
            const payload = {
                ...data,
                items
            };

            return await this.rmsPurchaseRepository.update(id, payload);

        } catch (error) {
            console.error("Update Purchase Error:", error);
            throw error;
        }
    }


    // ===============================
    // ✅ DROPDOWN
    // ===============================
    public async getItemDropdown(): Promise<{ id: string; label: string }[]> {
        try {
            return await this.rmsPurchaseRepository.getDataByItemId();
        } catch (error) {
            console.error("Dropdown Error:", error);
            throw new Error("Failed to load dropdown");
        }
    }

    // ===============================
    // 🔢 PURCHASE NUMBER
    // ===============================
    public async generatePurchaseNumber(supplierCode: string): Promise<string> {
        try {
            const result = await AppDataSource.query(`
                SELECT
                CONCAT(
                    'PUR/',
                    TO_CHAR(NOW(), 'YYYYMM'),
                    '/',
                    $1::text,
                    '-',
                    LPAD(nextval('rms_purchase_seq')::text, 3, '0')
                ) AS "purchaseNumber"
            `, [supplierCode]);

            return result[0].purchaseNumber;
        } catch (error) {
            console.error("Generate Number Error:", error);
            throw new Error("Failed to generate purchase number");
        }
    }

    // ===============================
    // 📄 GENERATE PDF
    // ===============================
    
    public async generatePdf(id: number): Promise<{ pdfBuffer: Buffer; emailSent?: boolean }> {
        try {
            const purchase = await this.edit(id);
            if (!purchase) {
                throw new Error("Purchase not found");
            }

            // Preserve existing Purchase Items data and calculations
            const itemsWithDetails = purchase.items || [];

            const totalAmount = itemsWithDetails.reduce((sum, item: any) => {
                const qty = Number(item.quantity) || 0;
                const price = Number(item.unitPrice) || 0;
                return sum + (qty * price);
            }, 0);

            const pdfDoc = await PDFDocument.create();

            // ================= FONTS =================
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

            // ================= BRANDING IMAGES =================
            const headerImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/header.png")
            );

            const footerImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/footer_my_number.png")
            );

            const signatureImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/masud.png")
            );

            const sealImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/sillrms.png")
            );

            // ================= PAGE CONFIGURATION =================
            const width = 595.28;
            const height = 841.89;
            const margin = 40;
            const contentWidth = width - (margin * 2);

            const HEADER_HEIGHT = 85;
            const FOOTER_HEIGHT = 45;

            const TOP_START = height - HEADER_HEIGHT - 22;
            const BOTTOM_LIMIT = FOOTER_HEIGHT + 16;

            // Reserve enough space for the final signature section
            const SIGNATURE_RESERVED_HEIGHT = 125;

            // ================= CORPORATE COLOURS =================
            const brandDark = rgb(0.16, 0.08, 0.04);
            const brandGold = rgb(1.0, 0.753, 0.0);
            const brandGoldSoft = rgb(1.0, 0.973, 0.89);

            const textPrimary = rgb(0.12, 0.13, 0.16);
            const textMuted = rgb(0.42, 0.45, 0.50);

            const borderColor = rgb(0.76, 0.78, 0.82);
            const borderDark = rgb(0.32, 0.34, 0.38);
            const zebraBg = rgb(0.975, 0.98, 0.99);

            let page = pdfDoc.addPage([width, height]);
            let yPosition = TOP_START;

            // ================= HELPERS =================

            const drawHeaderFooter = (targetPage: any = page) => {
                targetPage.drawImage(headerImage, {
                    x: 0,
                    y: height - HEADER_HEIGHT,
                    width,
                    height: HEADER_HEIGHT
                });

                targetPage.drawImage(footerImage, {
                    x: 0,
                    y: 0,
                    width,
                    height: FOOTER_HEIGHT
                });
            };

            const addNewPage = () => {
                page = pdfDoc.addPage([width, height]);
                drawHeaderFooter(page);
                yPosition = TOP_START;
                return page;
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

            const cleanText = (value: any): string => {
                return String(value ?? "")
                    .replace(/&bull;/gi, "-")
                    .replace(/&nbsp;/gi, " ")
                    .replace(/&amp;/gi, "&")
                    .replace(/&quot;/gi, '"')
                    .replace(/&#39;/gi, "'")
                    .replace(/&lt;/gi, "<")
                    .replace(/&gt;/gi, ">")
                    .replace(/<br\s*\/?>/gi, "\n")
                    .replace(/<\/p>/gi, "\n")
                    .replace(/<p[^>]*>/gi, "")
                    .replace(/<[^>]+>/g, "")
                    .replace(/[\u2018\u2019]/g, "'")
                    .replace(/[\u201C\u201D]/g, '"')
                    .replace(/[\u2013\u2014]/g, "-")
                    .replace(/\u00D7/g, "x")
                    .replace(/\u00A0/g, " ")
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

                if (!safeText) {
                    return [];
                }

                const paragraphs = safeText.split("\n");
                const lines: string[] = [];

                for (const paragraph of paragraphs) {
                    const words = paragraph.split(/\s+/);
                    let currentLine = "";

                    for (const word of words) {
                        const candidate = currentLine
                            ? `${currentLine} ${word}`
                            : word;

                        if (pdfFont.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
                            currentLine = candidate;
                        } else {
                            if (currentLine) {
                                lines.push(currentLine);
                            }

                            currentLine = word;

                            // Handle unusually long individual words
                            while (
                                currentLine &&
                                pdfFont.widthOfTextAtSize(currentLine, fontSize) > maxWidth
                            ) {
                                let cut = currentLine.length - 1;

                                while (
                                    cut > 1 &&
                                    pdfFont.widthOfTextAtSize(
                                        currentLine.substring(0, cut),
                                        fontSize
                                    ) > maxWidth
                                ) {
                                    cut--;
                                }

                                lines.push(currentLine.substring(0, cut));
                                currentLine = currentLine.substring(cut);
                            }
                        }
                    }

                    if (currentLine) {
                        lines.push(currentLine);
                    }
                }

                return lines;
            };

            const drawRightAlignedText = (
                text: string,
                rightX: number,
                y: number,
                size: number,
                pdfFont: any,
                color = textPrimary
            ) => {
                const textWidth = pdfFont.widthOfTextAtSize(text, size);

                page.drawText(text, {
                    x: rightX - textWidth,
                    y,
                    size,
                    font: pdfFont,
                    color
                });
            };

            const drawCenteredText = (
                text: string,
                centerX: number,
                y: number,
                size: number,
                pdfFont: any,
                color = textPrimary
            ) => {
                const textWidth = pdfFont.widthOfTextAtSize(text, size);

                page.drawText(text, {
                    x: centerX - (textWidth / 2),
                    y,
                    size,
                    font: pdfFont,
                    color
                });
            };

            // Draw complete table row background and grid
            const drawRowGrid = (
                x: number,
                topY: number,
                rowHeight: number,
                columnWidths: number[],
                backgroundColor?: any,
                lineColor = borderColor
            ) => {
                const totalWidth = columnWidths.reduce((sum, value) => sum + value, 0);
                const bottomY = topY - rowHeight;

                if (backgroundColor) {
                    page.drawRectangle({
                        x,
                        y: bottomY,
                        width: totalWidth,
                        height: rowHeight,
                        color: backgroundColor
                    });
                }

                // Horizontal borders
                page.drawLine({
                    start: { x, y: topY },
                    end: { x: x + totalWidth, y: topY },
                    thickness: 0.75,
                    color: lineColor
                });

                page.drawLine({
                    start: { x, y: bottomY },
                    end: { x: x + totalWidth, y: bottomY },
                    thickness: 0.75,
                    color: lineColor
                });

                // Vertical borders
                let currentX = x;

                page.drawLine({
                    start: { x: currentX, y: topY },
                    end: { x: currentX, y: bottomY },
                    thickness: 0.75,
                    color: lineColor
                });

                for (const columnWidth of columnWidths) {
                    currentX += columnWidth;

                    page.drawLine({
                        start: { x: currentX, y: topY },
                        end: { x: currentX, y: bottomY },
                        thickness: 0.75,
                        color: lineColor
                    });
                }
            };

            // ================= PURCHASE ITEMS TABLE =================

            // Keep the original Purchase Items columns
            // SL | Item Description | Qty | Unit Price | Amount
            const columns = [35, 265, 50, 85, 80];

            const colStarts: number[] = [];
            let currentColumnX = margin;

            for (const columnWidth of columns) {
                colStarts.push(currentColumnX);
                currentColumnX += columnWidth;
            }

            const tableWidth = columns.reduce((sum, value) => sum + value, 0);

            const drawTableHeader = () => {
                const HEADER_H = 25;

                if (yPosition - HEADER_H < BOTTOM_LIMIT + 20) {
                    addNewPage();
                }

                const topY = yPosition;
                const bottomY = topY - HEADER_H;

                // Gold header background
                page.drawRectangle({
                    x: margin,
                    y: bottomY,
                    width: tableWidth,
                    height: HEADER_H,
                    color: brandGold
                });

                drawRowGrid(
                    margin,
                    topY,
                    HEADER_H,
                    columns,
                    undefined,
                    borderDark
                );

                const labelY = bottomY + (HEADER_H - 8.5) / 2 - 1;          

                drawCenteredText(
                    "SL.No",
                    colStarts[0] + columns[0] / 2,
                    labelY,
                    8.5,
                    fontBold,
                    brandDark
                );

                page.drawText("Item Description", {
                    x: colStarts[1] + 7,
                    y: labelY,
                    size: 8.5,
                    font: fontBold,
                    color: brandDark
                });

                drawCenteredText(
                    "Qty",
                    colStarts[2] + columns[2] / 2,
                    labelY,
                    8.5,
                    fontBold,
                    brandDark
                );

                drawRightAlignedText(
                    "Unit Price",
                    colStarts[3] + columns[3] - 6,
                    labelY,
                    8.5,
                    fontBold,
                    brandDark
                );

                drawRightAlignedText(
                    "Amount",
                    colStarts[4] + columns[4] - 6,
                    labelY,
                    8.5,
                    fontBold,
                    brandDark
                );

                yPosition = bottomY - 2;
            };

            // ================= SIGNATURE SECTION =================

            const drawSignatureSection = () => {
                const signatureY = 112;

                // Prepared By - Left
                const leftX = margin;
                const signatureLineWidth = 155;

                page.drawLine({
                    start: { x: leftX, y: signatureY },
                    end: { x: leftX + signatureLineWidth, y: signatureY },
                    thickness: 0.75,
                    color: borderColor
                });

                page.drawText("Prepared By", {
                    x: leftX,
                    y: signatureY - 14,
                    size: 9,
                    font: fontBold,
                    color: textPrimary
                });

                const preparedBy = cleanText(purchase.username || "System User");
                const preparedByLines = wrapText(preparedBy, 145, font, 8.5);

                preparedByLines.slice(0, 2).forEach((line, index) => {
                    page.drawText(line, {
                        x: leftX,
                        y: signatureY - 27 - (index * 11),
                        size: 8.5,
                        font,
                        color: textMuted
                    });
                });
                
                // Authorized Signature - Right
                const rightX = width - margin - 155;

                const signatureDimensions = signatureImage.scaleToFit(85, 34);
                const sealDimensions = sealImage.scaleToFit(48, 48);

                // Masud's signature on the left
                page.drawImage(signatureImage, {
                    x: rightX,
                    y: signatureY + 5,
                    width: signatureDimensions.width,
                    height: signatureDimensions.height
                });

                // Official seal immediately to the right of the signature
                page.drawImage(sealImage, {
                    x: rightX + 95,
                    y: signatureY + 3,
                    width: sealDimensions.width,
                    height: sealDimensions.height
                });

                page.drawLine({
                    start: { x: rightX, y: signatureY },
                    end: { x: rightX + 155, y: signatureY },
                    thickness: 0.75,
                    color: borderColor
                });

                page.drawText("Authorized Signature", {
                    x: rightX,
                    y: signatureY - 14,
                    size: 9,
                    font: fontBold,
                    color: textPrimary
                });

                page.drawText("RMS Tech Solutions", {
                    x: rightX,
                    y: signatureY - 27,
                    size: 8.5,
                    font,
                    color: textMuted
                });

            };  

            // ================= FIRST PAGE HEADER =================

            drawHeaderFooter(page);

            page.drawText("PURCHASE ITEMS", {
                x: margin,
                y: yPosition,
                size: 17,
                font: fontBold,
                color: brandDark
            });

            yPosition -= 10;

            // Gold underline
            page.drawLine({
                start: { x: margin, y: yPosition },
                end: { x: width - margin, y: yPosition },
                thickness: 1.5,
                color: brandGold
            });

            yPosition -= 20;

            // ================= PURCHASE INFORMATION =================

            const boxWidth = contentWidth;
            const boxHeight = 75;
            const boxX = margin;
            const boxY = yPosition - boxHeight;

            page.drawRectangle({
                x: boxX,
                y: boxY,
                width: boxWidth,
                height: boxHeight,
                color: brandGoldSoft,
                borderColor,
                borderWidth: 0.75
            });

            const drawMetaLine = (
                label: string,
                value: string,
                x: number,
                y: number,
                maxWidth: number
            ) => {
                page.drawText(label, {
                    x,
                    y,
                    size: 8.5,
                    font: fontBold,
                    color: brandDark
                });

                const labelWidth = fontBold.widthOfTextAtSize(label, 8.5);

                const safeValue = cleanText(value || "N/A");
                const availableWidth = maxWidth - labelWidth - 7;

                const valueLines = wrapText(safeValue, availableWidth, font, 8.5);

                page.drawText(valueLines[0] || "N/A", {
                    x: x + labelWidth + 7,
                    y,
                    size: 8.5,
                    font,
                    color: textPrimary
                });
            };

            const leftMetaX = boxX + 12;
            const rightMetaX = boxX + 270;

            drawMetaLine(
                "PO Number:",
                purchase.purchaseNumber || "N/A",
                leftMetaX,
                boxY + 55,
                245
            );

            drawMetaLine(
                "Date:",
                formatDate((purchase as any).createdAt),
                leftMetaX,
                boxY + 35,
                245
            );

            const rightEdge = boxX + boxWidth - 12;

            drawRightAlignedText(
                `Supplier: ${cleanText(purchase.supplierName || "N/A")}`,
                rightEdge,
                boxY + 55,
                8.5,
                fontBold,
                brandDark
            );
            
            drawRightAlignedText(
                `Email: ${cleanText(purchase.supplierEmail || "N/A")}`,
                rightEdge,
                boxY + 35,
                8.5,
                font,
                textPrimary
            );

            yPosition = boxY - 22;

            // ================= NOTES / INSTRUCTIONS =================

            if (purchase.notes) {
                const noteLines = wrapText(
                    purchase.notes,
                    contentWidth - 16,
                    font,
                    9
                );

                const noteHeight = 17 + (noteLines.length * 13);

                if (yPosition - noteHeight < BOTTOM_LIMIT + 45) {
                    addNewPage();
                }

                page.drawText("Notes / Instructions:", {
                    x: margin,
                    y: yPosition,
                    size: 9.5,
                    font: fontBold,
                    color: brandDark
                });

                yPosition -= 16;

                for (const line of noteLines) {
                    if (yPosition < BOTTOM_LIMIT + 35) {
                        addNewPage();
                    }

                    page.drawText(line, {
                        x: margin + 4,
                        y: yPosition,
                        size: 9,
                        font,
                        color: textPrimary
                    });

                    yPosition -= 13;
                }

                yPosition -= 12;
            }

            // ================= TABLE TITLE =================

            drawCenteredText(
                "PURCHASE ITEMS DETAILS",
                width / 2,
                yPosition,
                11,
                fontBold,
                brandDark
            );

            yPosition -= 18;

            drawTableHeader();

            // ================= ITEM ROWS =================

            for (let i = 0; i < itemsWithDetails.length; i++) {
                const item: any = itemsWithDetails[i];

                const qty = Number(item.quantity) || 0;
                const unitPrice = Number(item.unitPrice) || 0;
                const amount = qty * unitPrice;

                // Preserve the existing description fields
                let description = cleanText(item.itemName || "");

                if (item.warranty) {
                    description += `\nWarranty: ${cleanText(item.warranty)}`;
                }

                if (item.description) {
                    description += `\n${cleanText(item.description)}`;
                }

                const wrappedLines = wrapText(
                    description,
                    columns[1] - 14,
                    font,
                    8.5
                );

                const rowHeight = Math.max(
                    (wrappedLines.length * 12) + 12,
                    27
                );

                // Page break with repeated table header
                if (yPosition - rowHeight < BOTTOM_LIMIT + 25) {
                    addNewPage();
                    drawTableHeader();
                }

                const topY = yPosition;
                const bottomY = topY - rowHeight;

                // Alternating row background
                const rowBackground = i % 2 === 0 ? zebraBg : undefined;

                drawRowGrid(
                    margin,
                    topY,
                    rowHeight,
                    columns,
                    rowBackground,
                    borderColor
                );

                const textY = topY - (rowHeight / 2) - 3;

                // Serial number
                drawCenteredText(
                    String(i + 1),
                    colStarts[0] + columns[0] / 2,
                    textY,
                    8.5,
                    font,
                    textPrimary
                );

                // Item description
                let descriptionY = textY;

                for (const line of wrappedLines) {
                    page.drawText(line, {
                        x: colStarts[1] + 7,
                        y: descriptionY,
                        size: 8.5,
                        font,
                        color: textPrimary
                    });

                    descriptionY -= 12;
                }

                // Quantity
                drawCenteredText(
                    String(qty),
                    colStarts[2] + columns[2] / 2,
                    textY,
                    8.5,
                    font,
                    textPrimary
                );

                // Unit price
                drawRightAlignedText(
                    this.formatCurrency(unitPrice),
                    colStarts[3] + columns[3] - 6,
                    textY,
                    8.5,
                    font,
                    textPrimary
                );

                // Amount
                drawRightAlignedText(
                    this.formatCurrency(amount),
                    colStarts[4] + columns[4] - 6,
                    textY,
                    8.5,
                    fontBold,
                    textPrimary
                );

                yPosition = bottomY;
            }
            
            //Total row height is fixed at 27 units
            
            const totalRowHeight = 27;

            if (yPosition - totalRowHeight - SIGNATURE_RESERVED_HEIGHT < BOTTOM_LIMIT) {
                addNewPage();
            }

            const totalTopY = yPosition;
            const totalBottomY = totalTopY - totalRowHeight;
            const totalTextY = totalBottomY + 9;

            // Draw complete total row
            page.drawRectangle({
                x: margin,
                y: totalBottomY,
                width: tableWidth,
                height: totalRowHeight,
                color: brandGoldSoft,
                borderColor: borderDark,
                borderWidth: 0.8,
            });

            // Vertical divider before Amount column
            page.drawLine({
                start: { x: colStarts[4], y: totalBottomY },
                end: { x: colStarts[4], y: totalTopY },
                thickness: 0.8,
                color: borderDark,
            });

            // Right-aligned label
            drawRightAlignedText(
                "Total Amount =",
                colStarts[4] - 10,
                totalTextY,
                9.5,
                fontBold,
                brandDark
            );

            // Amount inside the Amount column
            drawRightAlignedText(
                this.formatCurrency(totalAmount),
                margin + tableWidth - 10,
                totalTextY,
                9.5,
                fontBold,
                brandDark
            );

            yPosition = totalBottomY - 20;


            // ================= AMOUNT IN WORDS =================

            const amountInWords =
                `In Words: ${this.numberToWords(Math.floor(totalAmount))} only.`;

            const wordsLines = wrapText(
                amountInWords,
                contentWidth,
                font,
                9
            );

            const wordsHeight = wordsLines.length * 13;

            if (
                yPosition - wordsHeight - SIGNATURE_RESERVED_HEIGHT <
                BOTTOM_LIMIT
            ) {
                addNewPage();
            }

            for (const line of wordsLines) {
                page.drawText(line, {
                    x: margin,
                    y: yPosition,
                    size: 9,
                    font,
                    color: textPrimary
                });

                yPosition -= 13;
            }

            // ================= SIGNATURES & OFFICIAL SEAL =================

            // Keep the signature area clear of the table and amount in words.
            if (yPosition - SIGNATURE_RESERVED_HEIGHT < BOTTOM_LIMIT) {
                addNewPage();
            }

            drawSignatureSection();

            // ================= PAGE NUMBERS =================

            const allPages = pdfDoc.getPages();
            const totalPages = allPages.length;

            allPages.forEach((targetPage: any, index: number) => {
                const pageLabel = `Page ${index + 1} of ${totalPages}`;

                const labelWidth = font.widthOfTextAtSize(pageLabel, 7.5);

                targetPage.drawText(pageLabel, {
                    x: width - margin - labelWidth,
                    y: FOOTER_HEIGHT + 5,
                    size: 7.5,
                    font,
                    color: textMuted
                });
            });

            // ================= GENERATE PDF =================

            const pdfBytes = await pdfDoc.save();

            return {
                pdfBuffer: Buffer.from(pdfBytes),
                emailSent: false
            };

        } catch (error: any) {
            console.error("Error generating Purchase Items PDF:", error);

            throw new Error(
                `Failed to generate PDF: ${error.message}`
            );
        }
    }


    private formatCurrency(value: number): string {
        return `${value.toFixed(2)}`;
    }

    private numberToWords(amount: number): string {
        const units = [
            '',
            'One', 'Two', 'Three', 'Four', 'Five',
            'Six', 'Seven', 'Eight', 'Nine'
        ];

        const teens = [
            'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
            'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
        ];

        const tens = [
            '', '', 'Twenty', 'Thirty', 'Forty',
            'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
        ];

        const convertBelow100 = (num: number): string => {
            let text = '';

            if (num >= 20) {
                text += tens[Math.floor(num / 10)] + ' ';
                num %= 10;
            } else if (num >= 10) {
                text += teens[num - 10] + ' ';
                return text.trim();
            }

            if (num > 0) {
                text += units[num] + ' ';
            }

            return text.trim();
        };

        const convertBelow1000 = (num: number): string => {
            let text = '';

            if (num >= 100) {
                text += units[Math.floor(num / 100)] + ' Hundred ';
                num %= 100;
            }

            if (num > 0) {
                text += convertBelow100(num) + ' ';
            }

            return text.trim();
        };

        if (amount === 0) return 'Zero Taka';

        let result = '';

        const crore = Math.floor(amount / 10000000);
        amount %= 10000000;

        const lakh = Math.floor(amount / 100000);
        amount %= 100000;

        const thousand = Math.floor(amount / 1000);
        amount %= 1000;

        const hundredPart = amount;

        if (crore > 0) {
            result += convertBelow1000(crore) + ' Crore ';
        }

        if (lakh > 0) {
            result += convertBelow1000(lakh) + ' Lakh ';
        }

        if (thousand > 0) {
            result += convertBelow1000(thousand) + ' Thousand ';
        }

        if (hundredPart > 0) {
            result += convertBelow1000(hundredPart) + ' ';
        }

        return result.trim() + ' Taka Only';
    }
}