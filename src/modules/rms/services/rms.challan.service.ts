import { Config } from "../../../core/Config";
import fs from "fs";
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
    IRmsChallan,
    IRmsChallanItem,
    IRmsChallanRepository
} from "../interfaces/rms.challan.interface";
import { AppDataSource } from "../../../init";

const APP_CONFIG: Config = new Config(
    JSON.parse(fs.readFileSync("config.json").toString())
);

export class RmsChallanService {
    private rmsChallanRepository: IRmsChallanRepository;

    constructor(rmsChallanRepository: IRmsChallanRepository) {
        this.rmsChallanRepository = rmsChallanRepository;
    }

    // ✅ CREATE
    public async create(data: Partial<IRmsChallan>): Promise<IRmsChallan> {
        try {
            return await this.rmsChallanRepository.create(data);
        } catch (error) {
            console.error("Error in create challan service:", error);
            throw error;
        }
    }

    // ✅ GET ALL
    public async getAll(
        searchStr: string,
        page: number,
        limit: number
    ): Promise<{
        data: IRmsChallan[];
        total: number;
        totalPages: number;
        currentPage: number;
    }> {
        try {
            return await this.rmsChallanRepository.getAll(searchStr, page, limit);
        } catch (error) {
            console.error("Error fetching challan list:", error);
            throw new Error("Failed to fetch challans");
        }
    }

    // ✅ EDIT
    public async edit(id: number): Promise<IRmsChallan | null> {
        try {
            const record = await this.rmsChallanRepository.edit(id);
            if (!record) {
                return null;
            }
            return record;
        } catch (error) {
            console.error("Error fetching challan:", error);
            throw new Error("Failed to fetch challan");
        }
    }

    // ✅ UPDATE
    public async update(
        id: number,
        data: Partial<IRmsChallan>,
        items: IRmsChallanItem[]
    ): Promise<any> {
        try {
            return await this.rmsChallanRepository.update(id, data, items);
        } catch (error) {
            console.error("Error updating challan:", error);
            throw error;
        }
    }

    // ✅ CREATE FROM QUOTATION
    public async createFromQuotation(
        refNumber: string,
        userId?: number,
        items?: IRmsChallanItem[]
    ): Promise<IRmsChallan> {
        try {
            const quotationData = await this.rmsChallanRepository.getDataByQuotationId(refNumber);

            if (!quotationData.length) {
                throw new Error("Quotation not found");
            }
            if (!items?.length) {
                throw new Error("Select the physical serial numbers for quotation items before creating a challan");
            }

            const quotation = quotationData[0];
            const challanNumber = await this.generateChallanNumber(quotation.companyName);
            const quotedQuantities = new Map<number, number>();
            for (const quoteLine of quotationData) {
                const itemId = Number(quoteLine.itemId);
                quotedQuantities.set(itemId, (quotedQuantities.get(itemId) || 0) + Number(quoteLine.quarterly || 0));
            }
            for (const item of items) {
                const itemId = Number(item.itemId);
                const quantity = Number(item.deliveredQuantity);
                if (!quotedQuantities.has(itemId) || !Number.isInteger(quantity) ||
                    quantity <= 0 || quantity > Number(quotedQuantities.get(itemId))) {
                    throw new Error(`Invalid challan quantity for quotation item ${itemId}`);
                }
            }

            const challan = await this.create({
                challanNumber,
                quotationId: quotation.id,
                companyName: quotation.companyName,
                companyEmail: quotation.companyEmail,
                notes: quotation.discriptions || undefined,
                challanStatus: 'pending',
                createdBy: userId ? String(userId) : 'system',
                items: items.map(item => ({
                    ...item,
                    itemId: Number(item.itemId),
                    deliveredQuantity: Number(item.deliveredQuantity),
                    warranty: item.warranty !== undefined
                        ? item.warranty
                        : quotationData.find(
                            (quoteLine: any) => Number(quoteLine.itemId) === Number(item.itemId)
                        )?.warranty || "",
                    createdBy: userId ? String(userId) : 'system'
                }))
            });

            return challan;
        } catch (error) {
            console.error("Error creating challan from quotation:", error);
            throw error;
        }
    }

    public async getQuotationForChallan(refNumber: string): Promise<any> {
        const quotationData = await this.rmsChallanRepository.getDataByQuotationId(refNumber);

        if (!quotationData.length) {
            throw new Error("Quotation not found");
        }

        const firstRow = quotationData[0];

        return {
            quotationId: firstRow.id,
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
                itemPrice: item.itemPrice,
                warranty: item.warranty || "",
                deliveredQuantity: Number(item.quarterly || 0),
                availableStock: Number(item.availableStock || 0),
                notes: ''
            }))
        };
    }

    // ✅ DELETE
    public async delete(id: number): Promise<boolean> {
        try {
            return await this.rmsChallanRepository.delete(id);
        } catch (error) {
            console.error("Error in delete challan service:", error);
            throw new Error("Failed to delete challan");
        }
    }

    // ✅ GENERATE CHALLAN NUMBER
    public async generateChallanNumber(companyName: string): Promise<string> {
        const companyCode = companyName?.substring(0, 2).toUpperCase() || "XX";

        const refResult = await AppDataSource.query(`
            SELECT
            CONCAT(
                'CH/',
                TO_CHAR(NOW(), 'YYYYMM'),
                '/',
                $1::text,
                '-',
                LPAD(nextval('rms_challan_seq')::text, 3, '0')
            ) AS "challanNumber"
        `, [companyCode]);

        return refResult[0].challanNumber;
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
            console.error("Error loading challan dropdown:", error);
            throw new Error("Failed to load dropdown");
        }
    }

    // private wrapText(text: string, maxChars: number): string[] {
    //     if (!text) return [''];

    //     const words = text.split(' ');
    //     const lines: string[] = [];
    //     let line = '';

    //     for (const word of words) {
    //         if ((line + word).length > maxChars) {
    //             lines.push(line.trim());
    //             line = word + ' ';
    //         } else {
    //             line += word + ' ';
    //         }
    //     }

    //     if (line.trim()) lines.push(line.trim());

    //     return lines;
    // }

    // ✅ GENERATE PDF
    
   
public async generatePdf(id: number): Promise<{ pdfBuffer: Buffer }> {
        try {
            const challan = await this.edit(id);

            if (!challan) {
                throw new Error("Challan not found");
            }

            const items = challan.items || [];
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
                fs.readFileSync("src/public/dist/img/footer_my_number.png")
            );

            const signatureImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/masud.png")
            );

            const sealImage = await pdfDoc.embedPng(
                fs.readFileSync("src/public/dist/img/sillrms.png")
            );

            // =====================================
            // PAGE CONFIGURATION
            // =====================================
            const pageWidth = 595.28;
            const pageHeight = 841.89;

            const margin = 40;
            const tableWidth = pageWidth - margin * 2;

            const HEADER_HEIGHT = 85;
            const FOOTER_HEIGHT = 45;

            const BOTTOM_LIMIT = 165;
            const SIGNATURE_RESERVED_HEIGHT = 130;

            const HEADER_START_Y = pageHeight - 125;

            let yPosition = HEADER_START_Y;
            let page = pdfDoc.addPage([pageWidth, pageHeight]);

            // =====================================
            // BRAND COLORS
            // =====================================
            const brandDark = rgb(0.16, 0.08, 0.04);
            const brandGold = rgb(1, 0.753, 0);

            const textPrimary = rgb(0.12, 0.13, 0.16);
            const textMuted = rgb(0.42, 0.45, 0.50);
            const borderColor = rgb(0.76, 0.78, 0.82);
            const borderDark = rgb(0.32, 0.34, 0.38);
            const zebraBg = rgb(0.975, 0.98, 0.99);

            // =====================================
            // TEXT HELPERS
            // =====================================
            const cleanText = (value: any): string => {
                return String(value ?? "")
                    .replace(/&bull;/gi, "•")
                    .replace(/&nbsp;/gi, " ")
                    .replace(/&amp;/gi, "&")
                    .replace(/&quot;/gi, '"')
                    .replace(/&#39;/gi, "'")
                    .replace(/<br\s*\/?>/gi, "\n")
                    .replace(/<\/p>/gi, "\n\n")
                    .replace(/<p[^>]*>/gi, "")
                    .replace(/<li[^>]*>/gi, "• ")
                    .replace(/<\/li>/gi, "\n")
                    .replace(/<\/?(ul|ol)[^>]*>/gi, "\n")
                    .replace(/<[^>]+>/g, "")
                    .replace(/\r\n/g, "\n")
                    .replace(/\r/g, "\n")
                    .replace(/\t/g, " ")
                    .replace(/[ \t]*\n[ \t]*/g, "\n")
                    .replace(/[ ]{2,}/g, " ")
                    .replace(/\n{2,}/g, "\n")
                    .replace(/[^\x20-\x7E\n•]/g, "")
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
                const result: string[] = [];

                for (const paragraph of paragraphs) {
                    const words = paragraph.split(/\s+/).filter(Boolean);
                    let currentLine = "";

                    for (const word of words) {
                        const testLine = currentLine
                            ? `${currentLine} ${word}`
                            : word;

                        const testWidth = pdfFont.widthOfTextAtSize(
                            testLine,
                            fontSize
                        );

                        if (testWidth > maxWidth && currentLine) {
                            result.push(currentLine);
                            currentLine = word;
                        } else {
                            currentLine = testLine;
                        }
                    }

                    if (currentLine) {
                        result.push(currentLine);
                    }
                }

                return result;
            };

            const drawCenteredText = (
                text: string,
                centerX: number,
                y: number,
                size: number,
                pdfFont: any,
                color: any
            ) => {
                const textWidth = pdfFont.widthOfTextAtSize(text, size);
                page.drawText(text, {
                    x: centerX - textWidth / 2,
                    y,
                    size,
                    font: pdfFont,
                    color
                });
            };

            // =====================================
            // DESCRIPTION HELPERS
            // =====================================
            interface DescriptionLine {
                label: string;
                text: string;
            }

            const buildSerialNumbers = (item: any): string[] => {
                return Array.isArray(item.serialNumbers)
                    ? item.serialNumbers
                        .map((serialNumber: unknown) => cleanText(serialNumber))
                        .filter(Boolean)
                    : [];
            };

            const buildDescriptionLines = (
                item: any,
                qty: number,
                maxWidth: number,
                fontSize: number
            ): DescriptionLine[] => {
                const result: DescriptionLine[] = [];

                const brand = cleanText(item.itemName || "");
                const model = cleanText(item.itemModel || "");
                const origin = cleanText(item.manufactureOrigin || "");
                const serialList = buildSerialNumbers(item);

                const fields: { label: string; value: string }[] = [
                    { label: "Brand:", value: brand },
                    { label: "Model:", value: model },
                    { label: "Origin:", value: origin },
                    {
                        label: "SN:",
                        value: serialList.length > 0 ? serialList.join(", ") : ""
                    }
                ];

                for (const field of fields) {
                    if (!field.value) continue;

                    const labelWidth = fontBold.widthOfTextAtSize(
                        field.label,
                        fontSize
                    );
                    const firstWidth = Math.max(maxWidth - labelWidth - 5, 40);

                    const paragraphs = field.value.split("\n");
                    let isFirstLine = true;

                    for (const paragraph of paragraphs) {
                        const words = paragraph.split(/\s+/).filter(Boolean);
                        let currentLine = "";

                        for (const word of words) {
                            const availableWidth = isFirstLine
                                ? firstWidth
                                : maxWidth;

                            const testLine = currentLine
                                ? `${currentLine} ${word}`
                                : word;

                            const testWidth = font.widthOfTextAtSize(
                                testLine,
                                fontSize
                            );

                            if (testWidth > availableWidth && currentLine) {
                                result.push({
                                    label: isFirstLine ? field.label : "",
                                    text: currentLine
                                });

                                isFirstLine = false;
                                currentLine = word;
                            } else {
                                currentLine = testLine;
                            }
                        }

                        if (currentLine) {
                            result.push({
                                label: isFirstLine ? field.label : "",
                                text: currentLine
                            });

                            isFirstLine = false;
                        }
                    }
                }

                return result;
            };

            // =====================================
            // HEADER AND FOOTER
            // =====================================
            const drawHeaderFooter = (targetPage: any) => {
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
                yPosition = HEADER_START_Y;
                return page;
            };

            drawHeaderFooter(page);

            // =====================================
            // TABLE CONFIGURATION
            // =====================================
            const cols = [55, 95, 275, 90];

            const colStarts = [
                margin,
                margin + cols[0],
                margin + cols[0] + cols[1],
                margin + cols[0] + cols[1] + cols[2]
            ];

            const colCenters = cols.map(
                (width, index) => colStarts[index] + width / 2
            );

            // =====================================
            // TABLE GRID & HEADER
            // =====================================
            const drawTableGrid = (
                topY: number,
                rowHeight: number,
                background?: any
            ) => {
                const bottomY = topY - rowHeight;

                page.drawRectangle({
                    x: margin,
                    y: bottomY,
                    width: tableWidth,
                    height: rowHeight,
                    color: background,
                    borderColor: rgb(0, 0, 0),
                    borderWidth: 0.8
                });

                let currentX = margin;

                for (let i = 0; i < cols.length - 1; i++) {
                    currentX += cols[i];

                    page.drawLine({
                        start: { x: currentX, y: topY },
                        end: { x: currentX, y: bottomY },
                        thickness: 0.8,
                        color: rgb(0, 0, 0)
                    });
                }
            };

            const drawTableHeader = (topY: number) => {
                const headerHeight = 25;
                const bottomY = topY - headerHeight;

                page.drawRectangle({
                    x: margin,
                    y: bottomY,
                    width: tableWidth,
                    height: headerHeight,
                    color: brandGold,
                    borderColor: rgb(0, 0, 0),
                    borderWidth: 0.8
                });

                let currentX = margin;

                for (let i = 0; i < cols.length - 1; i++) {
                    currentX += cols[i];

                    page.drawLine({
                        start: { x: currentX, y: topY },
                        end: { x: currentX, y: bottomY },
                        thickness: 0.8,
                        color: rgb(0, 0, 0)
                    });
                }

                const headerTextY = bottomY + (headerHeight - 10) / 2 + 1;
                const headers = ["SL.No", "Item", "Description", "Quantity"];

                headers.forEach((header, index) => {
                    drawCenteredText(
                        header,
                        colCenters[index],
                        headerTextY,
                        10,
                        fontBold,
                        rgb(0, 0, 0)
                    );
                });
            };

            // =====================================
            // CHALLAN TITLE & INFO BOX
            // =====================================
            drawCenteredText(
                "DELIVERY CHALLAN",
                pageWidth / 2,
                yPosition,
                17,
                fontBold,
                brandDark
            );

            yPosition -= 35;

            const infoBoxHeight = 88;
            const infoBoxTop = yPosition;
            const infoBoxBottom = infoBoxTop - infoBoxHeight;

            page.drawRectangle({
                x: margin,
                y: infoBoxBottom,
                width: tableWidth,
                height: infoBoxHeight,
                color: zebraBg,
                borderColor,
                borderWidth: 0.8
            });

            const infoLeftX = margin + 12;
            const infoRightX = margin + 270;

            const infoRow1Y = infoBoxTop - 23;
            const infoRow2Y = infoBoxTop - 46;
            const infoRow3Y = infoBoxTop - 69;

            const createdDate = challan.created_at
                ? new Date(challan.created_at)
                : new Date();
            const dateStr = createdDate.toLocaleDateString("en-GB");

            const drawMeta = (
                label: string,
                value: string,
                x: number,
                y: number,
                maxWidth: number
            ) => {
                page.drawText(label, {
                    x,
                    y,
                    size: 9,
                    font: fontBold,
                    color: brandDark
                });

                const labelWidth = fontBold.widthOfTextAtSize(label, 9);
                const valueLines = wrapText(
                    value || "N/A",
                    maxWidth - labelWidth - 5,
                    font,
                    9
                );

                if (valueLines.length > 0) {
                    page.drawText(valueLines[0], {
                        x: x + labelWidth + 5,
                        y,
                        size: 9,
                        font,
                        color: textPrimary
                    });
                }
            };

            drawMeta(
                "Challan No:",
                cleanText(challan.challanNumber || "N/A"),
                infoLeftX,
                infoRow1Y,
                245
            );

            drawMeta("Date:", dateStr, infoLeftX, infoRow2Y, 245);

            drawMeta(
                "Company Name:",
                cleanText(challan.companyName || "N/A"),
                infoLeftX,
                infoRow3Y,
                245
            );

            drawMeta(
                "Status:",
                cleanText(challan.challanStatus || "N/A"),
                infoRightX,
                infoRow1Y,
                240
            );

            drawMeta(
                "Email:",
                cleanText(challan.companyEmail || "N/A"),
                infoRightX,
                infoRow2Y,
                240
            );

            yPosition = infoBoxBottom - 28;

            // =====================================
            // ITEM TABLE HEADER & ROWS
            // =====================================
            drawTableHeader(yPosition);
            yPosition -= 25;

            const lineHeight = 13;

            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const quantity = Number(item.deliveredQuantity || 0);

                const itemTypeLines = wrapText(
                    cleanText(item.itemType || "N/A"),
                    cols[1] - 10,
                    font,
                    9
                );

                const descriptionLines = buildDescriptionLines(
                    item,
                    quantity,
                    cols[2] - 14,
                    9
                );

                const maxLines = Math.max(
                    descriptionLines.length,
                    itemTypeLines.length,
                    1
                );

                const rowHeight = Math.max(maxLines * lineHeight + 16, 35);

                if (yPosition - rowHeight < BOTTOM_LIMIT) {
                    addNewPage();
                    drawTableHeader(yPosition);
                    yPosition -= 25;
                }

                const rowTopY = yPosition;
                const rowBottomY = rowTopY - rowHeight;
                const rowBackground = i % 2 === 0 ? undefined : zebraBg;

                drawTableGrid(rowTopY, rowHeight, rowBackground);

                const centerTextY = rowBottomY + (rowHeight - 9) / 2 + 1;
                const serialText = String(i + 1).padStart(2, "0");

                drawCenteredText(
                    serialText,
                    colCenters[0],
                    centerTextY,
                    9,
                    font,
                    textPrimary
                );

                const itemBlockHeight = itemTypeLines.length * lineHeight;
                const itemStartY =
                    rowBottomY +
                    (rowHeight - itemBlockHeight) / 2 +
                    (itemTypeLines.length - 1) * lineHeight +
                    2;

                itemTypeLines.forEach((line, index) => {
                    drawCenteredText(
                        line,
                        colCenters[1],
                        itemStartY - index * lineHeight,
                        9,
                        font,
                        textPrimary
                    );
                });

                const descriptionBlockHeight = descriptionLines.length * lineHeight;
                const descriptionStartY =
                    rowBottomY +
                    (rowHeight - descriptionBlockHeight) / 2 +
                    (descriptionLines.length - 1) * lineHeight +
                    2;

                descriptionLines.forEach((line, index) => {
                    const currentY = descriptionStartY - index * lineHeight;
                    const descriptionX = colStarts[2] + 7;

                    if (line.label) {
                        page.drawText(line.label, {
                            x: descriptionX,
                            y: currentY,
                            size: 9,
                            font: fontBold,
                            color: textPrimary
                        });

                        const labelWidth = fontBold.widthOfTextAtSize(
                            line.label,
                            9
                        );

                        page.drawText(line.text, {
                            x: descriptionX + labelWidth + 5,
                            y: currentY,
                            size: 9,
                            font,
                            color: textPrimary
                        });
                    } else {
                        page.drawText(line.text, {
                            x: descriptionX,
                            y: currentY,
                            size: 9,
                            font,
                            color: textPrimary
                        });
                    }
                });

                const quantityText = `${String(quantity).padStart(2, "0")} Pcs`;
                drawCenteredText(
                    quantityText,
                    colCenters[3],
                    centerTextY,
                    9,
                    font,
                    textPrimary
                );

                yPosition = rowBottomY;
            }

            // =====================================
            // REMARKS SECTION
            // =====================================
            const challanNotes = cleanText(challan.notes || "N/A");
            const wrappedChallanNotes = wrapText(
                challanNotes,
                tableWidth - 15,
                font,
                9
            );

            const remarksHeight =
                35 + Math.max(wrappedChallanNotes.length, 1) * 13;

            if (
                yPosition - remarksHeight - SIGNATURE_RESERVED_HEIGHT <
                BOTTOM_LIMIT
            ) {
                addNewPage();
            }

            yPosition -= 25;

            page.drawText("Remarks:", {
                x: margin,
                y: yPosition,
                size: 10,
                font: fontBold,
                color: brandDark
            });

            yPosition -= 17;

            if (wrappedChallanNotes.length === 0) {
                page.drawText("N/A", {
                    x: margin,
                    y: yPosition,
                    size: 9,
                    font,
                    color: textPrimary
                });
                yPosition -= 13;
            } else {
                wrappedChallanNotes.forEach(line => {
                    page.drawText(line, {
                        x: margin,
                        y: yPosition,
                        size: 9,
                        font,
                        color: textPrimary
                    });
                    yPosition -= 13;
                });
            }

            // =====================================
            // SIGNATURE SECTION (3 COLUMNS)
            // =====================================
            const drawSignatureSection = () => {
                const signatureY = 112;
                const colBlockWidth = 150;

                // 1. Prepared By - Left
                const leftX = margin;

                page.drawLine({
                    start: { x: leftX, y: signatureY },
                    end: { x: leftX + colBlockWidth, y: signatureY },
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

                const preparedBy = cleanText(
                    challan.username || "System Generated"
                );
                const preparedByLines = wrapText(
                    preparedBy,
                    colBlockWidth - 10,
                    font,
                    8.5
                );

                preparedByLines.slice(0, 2).forEach((line, index) => {
                    page.drawText(line, {
                        x: leftX,
                        y: signatureY - 27 - index * 11,
                        size: 8.5,
                        font,
                        color: textMuted
                    });
                });

                // 2. Received By - Center
                const centerX = margin + (tableWidth - colBlockWidth) / 2;

                page.drawLine({
                    start: { x: centerX, y: signatureY },
                    end: { x: centerX + colBlockWidth, y: signatureY },
                    thickness: 0.75,
                    color: borderColor
                });

                page.drawText("Received By", {
                    x: centerX,
                    y: signatureY - 14,
                    size: 9,
                    font: fontBold,
                    color: textPrimary
                });

                const receiverName = cleanText(
                    challan.receivedBy || challan.companyName || ""
                );
                if (receiverName) {
                    const receiverLines = wrapText(
                        receiverName,
                        colBlockWidth - 10,
                        font,
                        8.5
                    );
                    receiverLines.slice(0, 2).forEach((line, index) => {
                        page.drawText(line, {
                            x: centerX,
                            y: signatureY - 27 - index * 11,
                            size: 8.5,
                            font,
                            color: textMuted
                        });
                    });
                }

                // 3. Authorized Signature - Right
                const rightX = pageWidth - margin - colBlockWidth;

                const signatureDimensions = signatureImage.scaleToFit(85, 34);
                const sealDimensions = sealImage.scaleToFit(48, 48);

                page.drawImage(signatureImage, {
                    x: rightX,
                    y: signatureY + 5,
                    width: signatureDimensions.width,
                    height: signatureDimensions.height
                });

                page.drawImage(sealImage, {
                    x: rightX + 95,
                    y: signatureY + 3,
                    width: sealDimensions.width,
                    height: sealDimensions.height
                });

                page.drawLine({
                    start: { x: rightX, y: signatureY },
                    end: { x: rightX + colBlockWidth, y: signatureY },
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

            if (yPosition - SIGNATURE_RESERVED_HEIGHT < BOTTOM_LIMIT) {
                addNewPage();
            }

            drawSignatureSection();

            // =====================================
            // PAGE NUMBERS
            // =====================================
            const allPages = pdfDoc.getPages();
            const totalPages = allPages.length;

            allPages.forEach((targetPage: any, index: number) => {
                const pageLabel = `Page ${index + 1} of ${totalPages}`;
                const labelWidth = font.widthOfTextAtSize(pageLabel, 7.5);

                targetPage.drawText(pageLabel, {
                    x: pageWidth - margin - labelWidth,
                    y: FOOTER_HEIGHT + 5,
                    size: 7.5,
                    font,
                    color: textMuted
                });
            });

            const pdfBytes = await pdfDoc.save();
            return { pdfBuffer: Buffer.from(pdfBytes) };
        } catch (error) {
            throw error;
        }
    }



    // Helper method to get items with details
    private async getItemsWithDetails(items: IRmsChallanItem[]): Promise<any[]> {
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