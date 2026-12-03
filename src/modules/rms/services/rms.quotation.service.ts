import { Config } from "../../../core/Config";
// import fs from "fs";
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
    IRmsQuotation,
    IRmsQuotationItem,
    IRmsQuotationRepository
} from "../interfaces/rms.quotation.interface";
import { AppDataSource } from "../../../init";
import * as fs from 'fs';

const APP_CONFIG: Config = new Config(
    JSON.parse(fs.readFileSync("config.json").toString())
);

export class RmsQuotationService {
    private rmsQuotationRepository: IRmsQuotationRepository;

    constructor(rmsQuotationRepository: IRmsQuotationRepository) {
        this.rmsQuotationRepository = rmsQuotationRepository;
    }

    // ✅ CREATE (Parent + Items)
    public async create(data: Partial<IRmsQuotation>): Promise<IRmsQuotation> {
        try {
            return await this.rmsQuotationRepository.createQuotation(data);
        } catch (error) {
            console.error("Error in create service:", error);
            throw new Error("Failed to create quotation");
        }
    }

    // ✅ GET ALL
    public async getAll(
        searchStr: string,
        page: number,
        limit: number
    ): Promise<{
        data: IRmsQuotation[];
        total: number;
        totalPages: number;
        currentPage: number;
    }> {
        try {
            return await this.rmsQuotationRepository.getAll(searchStr, page, limit);
        } catch (error) {
            console.error("Error fetching quotation list:", error);
            throw new Error("Failed to fetch quotations");
        }
    }

    // ✅ EDIT (single with items)
    public async edit(id: number): Promise<IRmsQuotation | null> {
        try {
            const record = await this.rmsQuotationRepository.edit(id);

            if (!record) {
                return null;
            }

            return record;

        } catch (error) {
            console.error("Error fetching quotation:", error);
            throw new Error("Failed to fetch quotation");
        }
    }

    // ✅ UPDATE (Parent + Items)
    public async update(
        id: number,
        data: Partial<IRmsQuotation>,
        items: IRmsQuotationItem[]
    ): Promise<any> {
        try {
            return await this.rmsQuotationRepository.update(id, data, items);
        } catch (error) {
            console.error("Error updating quotation:", error);
            throw new Error("Failed to update quotation");
        }
    }

    // ✅ DROPDOWN
    public async getItemDropdown(): Promise<{ id: string; label: string }[]> {
        try {
            return await this.rmsQuotationRepository.getDataByItemId();
        } catch (error) {
            console.error("Error loading dropdown:", error);
            throw new Error("Failed to load dropdown");
        }
    }

    public async getTermsConditionDropdown(): Promise<{ id: string; label: string }[]> {
        try {
            return await this.rmsQuotationRepository.getDataByTermsConditionId();
        } catch (error) {
            console.error("Error loading dropdown:", error);
            throw new Error("Failed to load dropdown");
        }
    }

    public async generateRefNumber(companyName: string): Promise<string> {

        const companyCode =
            companyName?.substring(0, 2).toUpperCase() || "XX";

        const refResult = await AppDataSource.query(`
            SELECT
            CONCAT(
                'RMS/',
                TO_CHAR(NOW(), 'YYYYMM'),
                '/',
                $1::text,
                '-',
                LPAD(nextval('rms_ref_seq')::text, 3, '0')
            ) AS "refNumber"
        `, [companyCode]);

        return refResult[0].refNumber;
    }

    public async generatePdf(id: number): Promise<{ pdfBuffer: Buffer; emailSent?: boolean }> {
        try {
            const quotation = await this.edit(id);
            if (!quotation) {
                throw new Error("Quotation not found");
            }

            const itemsWithDetails = await this.getItemsWithDetails(quotation.items || []);
            const totalAmount = itemsWithDetails.reduce((sum, item) => {
                const qty = Number(item.quarterly) || 0;
                const price = Number(item.rmsPrice) || 0;
                return sum + (qty * price);
            }, 0);

            const pdfDoc = await PDFDocument.create();

            // Embed Fonts
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

            // Load Branding & Signature Images
            const headerImage = await pdfDoc.embedPng(fs.readFileSync("src/public/dist/img/header.png"));
            const sillImage = await pdfDoc.embedPng(fs.readFileSync("src/public/dist/img/sillrms.png"));
            const footerImage = await pdfDoc.embedPng(fs.readFileSync("src/public/dist/img/footer_my_number.png"));
            const signatureImage = await pdfDoc.embedPng(fs.readFileSync("src/public/dist/img/masud.png"));

            // Page Layout Constants (A4)
            const width = 595.28;
            const height = 841.89;
            const margin = 40;
            const contentWidth = width - (margin * 2); // 515.28pt
            const HEADER_HEIGHT = 85;
            const FOOTER_HEIGHT = 45;
            const TOP_START = height - HEADER_HEIGHT - 22; // 734.89pt
            const BOTTOM_LIMIT = FOOTER_HEIGHT + 16; // 61pt

            // Corporate Palette (Matching RMS Header/Footer & Word Quotation)
            const brandDark = rgb(0.16, 0.08, 0.04);
            const brandGold = rgb(1.0, 0.753, 0.0); // #FFC000
            const brandGoldSoft = rgb(1.0, 0.973, 0.89);
            const textPrimary = rgb(0.12, 0.13, 0.16);
            const textMuted = rgb(0.42, 0.45, 0.50);
            const borderColor = rgb(0.76, 0.78, 0.82);
            const borderDark = rgb(0.32, 0.34, 0.38);
            const zebraBg = rgb(0.975, 0.98, 0.99);

            let page = pdfDoc.addPage([width, height]);
            let yPosition = TOP_START;

            // ================= HELPERS =================
            const drawHeaderFooter = (p: any) => {
                p.drawImage(headerImage, { x: 0, y: height - HEADER_HEIGHT, width, height: HEADER_HEIGHT });
                p.drawImage(footerImage, { x: 0, y: 0, width, height: FOOTER_HEIGHT });
            };

            const addNewPage = () => {
                page = pdfDoc.addPage([width, height]);
                drawHeaderFooter(page);
                yPosition = TOP_START;
                return page;
            };

            const formatDate = (rawDate: any): string => {
                const d = rawDate ? new Date(rawDate) : new Date();
                if (isNaN(d.getTime())) {
                    return new Date().toLocaleDateString("en-GB").replace(/\//g, "-");
                }
                const day = String(d.getDate()).padStart(2, "0");
                const month = String(d.getMonth() + 1).padStart(2, "0");
                const year = d.getFullYear();
                return `${day}-${month}-${year}`;
            };

            const cleanText = (text: any): string => {
                return String(text || "")
                    // Decode common HTML entities
                    .replace(/&bull;/gi, "•")
                    .replace(/&nbsp;/gi, " ")
                    .replace(/&amp;/gi, "&")
                    .replace(/&quot;/gi, '"')
                    .replace(/&#39;/gi, "'")
                    .replace(/&lt;/gi, "<")
                    .replace(/&gt;/gi, ">")
                    // Convert HTML line/list structure to plain newlines & bullets
                    .replace(/<br\s*\/?>/gi, "\n")
                    .replace(/<\/p>/gi, "\n\n")
                    .replace(/<p[^>]*>/gi, "")
                    .replace(/<li[^>]*>/gi, "• ")
                    .replace(/<\/li>/gi, "\n")
                    .replace(/<\/?(ul|ol)[^>]*>/gi, "\n")
                    .replace(/<[^>]+>/g, "")
                    // Normalize Unicode typography to WinAnsi-safe equivalents
                    .replace(/[\u2018\u2019]/g, "'")
                    .replace(/[\u201C\u201D]/g, '"')
                    .replace(/[\u2013\u2014]/g, "-")
                    .replace(/\u00D7/g, "x")
                    .replace(/\u00A0/g, " ")
                    .replace(/[\u2022\u25CF\u25AA\u25E6]/g, "•")
                    // Normalize line endings & whitespace
                    .replace(/\r\n/g, "\n")
                    .replace(/\r/g, "\n")
                    .replace(/\t/g, " ")
                    .replace(/[ \t]*\n[ \t]*/g, "\n")
                    .replace(/[ ]{2,}/g, " ")
                    .replace(/\n{3,}/g, "\n\n")
                    // Strip remaining non-WinAnsi characters while preserving bullets and newlines
                    .replace(/[^\x20-\x7E\n•]/g, "")
                    .trim();
            };

            const wrapText = (
                text: string,
                maxWidth: number,
                pdfFont: any,
                fontSize: number
            ): string[] => {
                const safeText = cleanText(text);
                if (!safeText) {
                    return [];
                }

                const paragraphs = safeText.split("\n\n");
                const lines: string[] = [];

                for (const paragraph of paragraphs) {
                    const trimmedParagraph = paragraph.trim();
                    if (!trimmedParagraph) {
                        continue;
                    }

                    const rawLines = trimmedParagraph.split("\n");
                    for (const rawLine of rawLines) {
                        const lineText = rawLine.trim();
                        if (!lineText) {
                            continue;
                        }

                        const isBullet = lineText.startsWith("•");
                        const bulletPrefix = isBullet ? "• " : "";
                        const continuationIndent = isBullet ? "   " : "";
                        const content = isBullet ? lineText.substring(1).trim() : lineText;

                        if (!content) {
                            continue;
                        }

                        const words = content.split(/\s+/);
                        let currentLine = bulletPrefix;

                        for (const word of words) {
                            const candidate = currentLine === bulletPrefix || currentLine === continuationIndent
                                ? `${currentLine}${word}`
                                : `${currentLine} ${word}`;

                            if (pdfFont.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
                                currentLine = candidate;
                            } else {
                                if (currentLine !== bulletPrefix && currentLine !== continuationIndent) {
                                    lines.push(currentLine);
                                    currentLine = `${continuationIndent}${word}`;
                                } else {
                                    currentLine = `${currentLine}${word}`;
                                }

                                // Hard-break single words/codes wider than maxWidth
                                while (pdfFont.widthOfTextAtSize(currentLine, fontSize) > maxWidth) {
                                    let cut = currentLine.length - 1;
                                    while (cut > 1 && pdfFont.widthOfTextAtSize(currentLine.slice(0, cut), fontSize) > maxWidth) {
                                        cut--;
                                    }
                                    if (cut <= continuationIndent.length) {
                                        break;
                                    }
                                    lines.push(currentLine.slice(0, cut));
                                    currentLine = `${continuationIndent}${currentLine.slice(cut)}`;
                                }
                            }
                        }

                        if (currentLine.trim()) {
                            lines.push(currentLine);
                        }
                    }

                    lines.push("");
                }

                while (lines.length > 0 && lines[lines.length - 1] === "") {
                    lines.pop();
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
                const w = pdfFont.widthOfTextAtSize(text, size);
                page.drawText(text, { x: rightX - w, y, size, font: pdfFont, color });
            };

            const drawCenteredText = (
                text: string,
                centerX: number,
                y: number,
                size: number,
                pdfFont: any,
                color = textPrimary
            ) => {
                const w = pdfFont.widthOfTextAtSize(text, size);
                page.drawText(text, { x: centerX - (w / 2), y, size, font: pdfFont, color });
            };

            const drawSignatureAndSealBlock = () => {
                const blockHeight = 92;
                if (yPosition - blockHeight < BOTTOM_LIMIT) {
                    addNewPage();
                }

                yPosition -= 10;
                page.drawText("Best Regards,", { x: margin, y: yPosition, size: 10.5, font: fontBold, color: brandDark });

                // Preserve natural aspect ratios for signature & circular seal
                const sigDims = signatureImage.scaleToFit(90, 34);
                const sealDims = sillImage.scaleToFit(72, 54);

                const sigTopY = yPosition - 7;
                const sigBottomY = sigTopY - sigDims.height;

                page.drawImage(signatureImage, {
                    x: margin,
                    y: sigBottomY,
                    width: sigDims.width,
                    height: sigDims.height
                });

                const lineY = sigBottomY - 3;
                page.drawLine({
                    start: { x: margin, y: lineY },
                    end: { x: margin + 165, y: lineY },
                    thickness: 0.75,
                    color: borderColor
                });

                page.drawText("Md. Masud Rana", { x: margin, y: lineY - 13, size: 10, font: fontBold, color: textPrimary });
                page.drawText("Technical Manager", { x: margin, y: lineY - 24, size: 9, font, color: textMuted });
                page.drawText("RMS Tech Solutions", { x: margin, y: lineY - 35, size: 9, font: fontBold, color: brandDark });

                // Official Seal centered horizontally beside signature block without distortion
                const sealX = (width - sealDims.width) / 2;
                const sealY = (lineY - 24) + ((sigTopY - (lineY - 24) - sealDims.height) / 2);
                page.drawImage(sillImage, {
                    x: sealX,
                    y: Math.max(sealY, BOTTOM_LIMIT + 2),
                    width: sealDims.width,
                    height: sealDims.height
                });

                yPosition = lineY - 40;
            };

            const refText = cleanText(quotation.refNumber || "");
            const dateStr = formatDate((quotation as any).createdAt);
            const companyText = cleanText(quotation.companyName || "");
            const emailText = cleanText(quotation.companyEmail || "");

            // Start Page 1
            drawHeaderFooter(page);

            // ================= PAGE 1: COVER LETTER =================
            page.drawText(`Ref: ${refText}`, { x: margin, y: yPosition, size: 10.5, font: fontBold, color: brandDark });
            drawRightAlignedText(`Date: ${dateStr}`, width - margin, yPosition, 10.5, fontBold, brandDark);

            yPosition -= 9;
            page.drawLine({
                start: { x: margin, y: yPosition },
                end: { x: width - margin, y: yPosition },
                thickness: 1.5,
                color: brandGold
            });

            yPosition -= 22;
            page.drawText("To:", { x: margin, y: yPosition, size: 9.5, font: fontBold, color: textMuted });
            yPosition -= 14;

            const companyLines = wrapText(companyText || "Valued Client", contentWidth, fontBold, 11);
            for (const line of companyLines) {
                page.drawText(line, { x: margin, y: yPosition, size: 11, font: fontBold, color: textPrimary });
                yPosition -= 14;
            }

            if (emailText) {
                page.drawText(`Email: ${emailText}`, { x: margin, y: yPosition, size: 9.5, font, color: textMuted });
                yPosition -= 14;
            }

            yPosition -= 8;

            // Subject Callout Bar
            const subjectText = cleanText(quotation.subject || "");
            const subjectLines = wrapText(`Subject: ${subjectText || "Commercial & Technical Quotation"}`, contentWidth - 22, fontBold, 10.5);
            const subjectBoxH = Math.max(subjectLines.length * 14 + 14, 28);

            page.drawRectangle({
                x: margin,
                y: yPosition - subjectBoxH + 10,
                width: contentWidth,
                height: subjectBoxH,
                color: brandGoldSoft
            });
            page.drawRectangle({
                x: margin,
                y: yPosition - subjectBoxH + 10,
                width: 3.5,
                height: subjectBoxH,
                color: brandGold
            });

            let subY = yPosition - 3;
            for (const line of subjectLines) {
                page.drawText(line, { x: margin + 12, y: subY, size: 10.5, font: fontBold, color: brandDark });
                subY -= 14;
            }

            yPosition -= subjectBoxH + 8;

            // Cover Letter Body
            const descriptionLines = wrapText(quotation.discriptions || "", contentWidth, font, 10);
            for (const line of descriptionLines) {
                if (yPosition < BOTTOM_LIMIT + 16) {
                    addNewPage();
                }

                if (line === "") {
                    yPosition -= 7;
                } else {
                    const isHeadingLine = /^Scope of Work/i.test(line) || /^Dear /i.test(line) || /^Greetings /i.test(line);
                    page.drawText(line, {
                        x: margin,
                        y: yPosition,
                        size: 10,
                        font: isHeadingLine ? fontBold : font,
                        color: textPrimary
                    });
                    yPosition -= 14.5;
                }
            }

            yPosition -= 10;
            drawSignatureAndSealBlock();

            // ================= PAGE 2+: QUOTATION SCHEDULE & ITEMS TABLE =================
            addNewPage();

            // Compact Metadata Header on Quotation Page
            page.drawText(`Ref: ${refText}`, { x: margin, y: yPosition, size: 9.5, font: fontBold, color: textMuted });
            drawRightAlignedText(`Date: ${dateStr}`, width - margin, yPosition, 9.5, fontBold, textMuted);
            yPosition -= 15;

            const quoteToLines = wrapText(`To: ${companyText || "Valued Client"}`, contentWidth, fontBold, 10);
            for (const line of quoteToLines) {
                page.drawText(line, { x: margin, y: yPosition, size: 10, font: fontBold, color: textPrimary });
                yPosition -= 13;
            }

            yPosition -= 8;
            drawCenteredText("QUOTATION", width / 2, yPosition, 15, fontBold, brandDark);
            yPosition -= 6;
            page.drawLine({
                start: { x: (width / 2) - 48, y: yPosition },
                end: { x: (width / 2) + 48, y: yPosition },
                thickness: 2,
                color: brandGold
            });
            yPosition -= 16;

            // 6 Columns matching Word Design: SL.No | Item | Description | Quantity | Unit Price | Amount
            // Total width = 32 + 86 + 205 + 50 + 68 + 74 = 515pt
            const tableWidth = 515;
            const cols = [32, 86, 205, 50, 68, 74];
            const colStarts: number[] = [];
            let runningX = margin;
            for (const cw of cols) {
                colStarts.push(runningX);
                runningX += cw;
            }

            const drawRowGrid = (
                yTop: number,
                rowH: number,
                columnWidths: number[],
                fillColor?: any,
                strokeColor = borderColor,
                strokeWidth = 0.6
            ) => {
                const rectY = yTop - rowH;
                if (fillColor) {
                    page.drawRectangle({
                        x: margin,
                        y: rectY,
                        width: tableWidth,
                        height: rowH,
                        color: fillColor
                    });
                }

                page.drawRectangle({
                    x: margin,
                    y: rectY,
                    width: tableWidth,
                    height: rowH,
                    borderColor: strokeColor,
                    borderWidth: strokeWidth
                });

                let cx = margin;
                for (let c = 0; c < columnWidths.length - 1; c++) {
                    cx += columnWidths[c];
                    page.drawLine({
                        start: { x: cx, y: yTop },
                        end: { x: cx, y: rectY },
                        thickness: strokeWidth,
                        color: strokeColor
                    });
                }
            };

            const HEADER_H = 26;
            const drawTableHeader = (yTop: number) => {
                drawRowGrid(yTop, HEADER_H, cols, brandGold, borderDark, 0.8);
                const labelY = yTop - 16.5;

                drawCenteredText("SL.No", colStarts[0] + (cols[0] / 2), labelY, 8.5, fontBold, brandDark);
                page.drawText("Item", { x: colStarts[1] + 5, y: labelY, size: 8.5, font: fontBold, color: brandDark });
                page.drawText("Description", { x: colStarts[2] + 6, y: labelY, size: 8.5, font: fontBold, color: brandDark });
                drawCenteredText("Qty", colStarts[3] + (cols[3] / 2), labelY, 8.5, fontBold, brandDark);
                drawRightAlignedText("Unit Price", colStarts[4] + cols[4] - 5, labelY, 8.5, fontBold, brandDark);
                drawRightAlignedText("Amount", colStarts[5] + cols[5] - 5, labelY, 8.5, fontBold, brandDark);
            };

            drawTableHeader(yPosition);
            yPosition -= HEADER_H;

            interface StyledLine {
                text: string;
                bold?: boolean;
                color?: any;
            }

            const buildItemDescLines = (item: any): StyledLine[] => {
                const styled: StyledLine[] = [];
                const pushWrapped = (raw: string, isBold = false, color = textPrimary) => {
                    const wrapped = wrapText(raw, cols[2] - 12, isBold ? fontBold : font, 8.5);
                    for (const l of wrapped) {
                        if (l === "") {
                            continue;
                        }
                        styled.push({ text: l, bold: isBold, color });
                    }
                };

                if (item.itemName) {
                    pushWrapped(`Brand: ${item.itemName}`, true, brandDark);
                }
                if (item.itemModel) {
                    pushWrapped(`Model: ${item.itemModel}`, true, brandDark);
                }
                const origin = item.manufactureOrigin || item.itemManufactureOrigin;
                if (origin) {
                    pushWrapped(`Origin: ${origin}`, false, textMuted);
                }
                if (item.itemConfigurations) {
                    pushWrapped(item.itemConfigurations, false, textPrimary);
                }
                if (item.warranty) {
                    pushWrapped(`Warranty: ${item.warranty}`, true, brandDark);
                }

                if (styled.length === 0) {
                    styled.push({ text: "-", bold: false, color: textMuted });
                }
                return styled;
            };

            if (itemsWithDetails.length === 0) {
                const emptyH = 30;
                drawRowGrid(yPosition, emptyH, [tableWidth], undefined, borderColor, 0.6);
                drawCenteredText("No items listed in this quotation.", margin + (tableWidth / 2), yPosition - 18, 9, font, textMuted);
                yPosition -= emptyH;
            } else {
                const topPad = 8;
                const bottomPad = 7;
                const lineH = 11.5;

                for (let i = 0; i < itemsWithDetails.length; i++) {
                    const item = itemsWithDetails[i];
                    const qty = Number(item.quarterly) || 0;
                    const price = Number(item.rmsPrice) || 0;
                    const sub = qty * price;

                    const itemTypeLines = wrapText(item.itemType || "Equipment", cols[1] - 10, fontBold, 8.5)
                        .filter(l => l !== "");
                    const descLines = buildItemDescLines(item);

                    const maxLines = Math.max(itemTypeLines.length, descLines.length, 1);
                    const rowH = Math.max((maxLines * lineH) + topPad + bottomPad - 3, 28);

                    if (yPosition - rowH < BOTTOM_LIMIT) {
                        addNewPage();
                        drawTableHeader(yPosition);
                        yPosition -= HEADER_H;
                    }

                    const fill = i % 2 === 1 ? zebraBg : undefined;
                    drawRowGrid(yPosition, rowH, cols, fill, borderColor, 0.6);

                    const firstBaselineY = yPosition - topPad - 6;
                    const singleLineMiddleY = yPosition - (rowH / 2) - 3;

                    // SL.No (zero-padded, vertically centered)
                    const slStr = String(i + 1).padStart(2, "0");
                    drawCenteredText(slStr, colStarts[0] + (cols[0] / 2), singleLineMiddleY, 8.5, fontBold, textPrimary);

                    // Item Type (vertically centered in row)
                    const typeBlockH = ((Math.max(itemTypeLines.length, 1) - 1) * lineH) + 6;
                    let typeY = yPosition - ((rowH - typeBlockH) / 2) - 6;
                    for (const typeLine of itemTypeLines) {
                        page.drawText(typeLine, { x: colStarts[1] + 5, y: typeY, size: 8.5, font: fontBold, color: textPrimary });
                        typeY -= lineH;
                    }

                    // Description
                    let descY = firstBaselineY;
                    for (const dl of descLines) {
                        page.drawText(dl.text, {
                            x: colStarts[2] + 6,
                            y: descY,
                            size: 8.5,
                            font: dl.bold ? fontBold : font,
                            color: dl.color || textPrimary
                        });
                        descY -= lineH;
                    }

                    // Qty (centered horizontally & vertically)
                    const qtyStr = qty > 0 && qty < 10 ? `0${qty}` : String(qty);
                    drawCenteredText(qtyStr, colStarts[3] + (cols[3] / 2), singleLineMiddleY, 8.5, font, textPrimary);

                    // Unit Price & Amount (right-aligned horizontally, centered vertically)
                    drawRightAlignedText(this.formatCurrency(price), colStarts[4] + cols[4] - 5, singleLineMiddleY, 8.5, font, textPrimary);
                    drawRightAlignedText(this.formatCurrency(sub), colStarts[5] + cols[5] - 5, singleLineMiddleY, 8.5, fontBold, brandDark);

                    yPosition -= rowH;
                }
            }

            // ================= SUMMARY TABLE (TOTAL + IN WORDS) =================
            const inWordsFull = `In Words: ${this.numberToWords(Math.floor(totalAmount))} Taka Only.`;
            const inWordsLines = wrapText(inWordsFull, tableWidth - 16, fontBold, 9.5).filter(l => l !== "");
            const totalRowH = 24;
            const inWordsRowH = Math.max(inWordsLines.length * 13 + 12, 24);

            if (yPosition - (totalRowH + inWordsRowH) < BOTTOM_LIMIT) {
                addNewPage();
            }

            const summaryLabelWidth = tableWidth - cols[5]; // 441pt
            const summaryCols = [summaryLabelWidth, cols[5]];

            drawRowGrid(yPosition, totalRowH, summaryCols, brandGoldSoft, borderDark, 0.8);
            drawRightAlignedText("Total Amount (BDT) =", margin + summaryLabelWidth - 8, yPosition - 15.5, 9.5, fontBold, brandDark);
            drawRightAlignedText(this.formatCurrency(totalAmount), margin + tableWidth - 5, yPosition - 15.5, 9.5, fontBold, brandDark);
            yPosition -= totalRowH;

            drawRowGrid(yPosition, inWordsRowH, [tableWidth], undefined, borderDark, 0.8);
            let wordsY = yPosition - 14;
            for (const wl of inWordsLines) {
                page.drawText(wl, { x: margin + 8, y: wordsY, size: 9, font: fontBold, color: brandDark });
                wordsY -= 13;
            }
            yPosition -= inWordsRowH;

            // ================= DYNAMIC TERMS & CONDITIONS =================
            const termRows: { label: string; value: string }[] = [
                { label: "1. Timeline:", value: cleanText(quotation.timeLine || "N/A") },
                { label: "2. Payment:", value: cleanText(quotation.payment || "N/A") },
                { label: "3. Warranty:", value: cleanText(quotation.warranty || "N/A") }
            ];

            const remarksClean = cleanText(quotation.remarks || "");
            if (remarksClean && remarksClean !== "-") {
                termRows.push({ label: "4. Remarks:", value: remarksClean });
            }

            // Pre-wrap each term so long payment/warranty clauses never overflow
            const wrappedTermBlocks = termRows.map(tr => {
                const labelWidth = fontBold.widthOfTextAtSize(`${tr.label} `, 9);
                const firstLineMaxW = contentWidth - 10 - labelWidth;
                const valueLines = wrapText(tr.value, Math.max(firstLineMaxW, 180), font, 9).filter(l => l !== "");
                return {
                    label: tr.label,
                    labelWidth,
                    lines: valueLines.length ? valueLines : ["N/A"]
                };
            });

            const termsTotalLines = wrappedTermBlocks.reduce((acc, b) => acc + b.lines.length, 0);
            const estimatedTermsH = 38 + (termsTotalLines * 13) + (wrappedTermBlocks.length * 3);

            if (yPosition - estimatedTermsH < BOTTOM_LIMIT) {
                addNewPage();
            }

            yPosition -= 16;
            page.drawText("Terms & Conditions:", { x: margin, y: yPosition, size: 10.5, font: fontBold, color: brandDark });
            yPosition -= 4;
            page.drawLine({
                start: { x: margin, y: yPosition },
                end: { x: margin + 108, y: yPosition },
                thickness: 1.2,
                color: brandGold
            });
            yPosition -= 13;

            for (const block of wrappedTermBlocks) {
                const neededH = block.lines.length * 13 + 3;
                if (yPosition - neededH < BOTTOM_LIMIT) {
                    addNewPage();
                }

                page.drawText(block.label, { x: margin + 4, y: yPosition, size: 9, font: fontBold, color: textPrimary });
                page.drawText(block.lines[0], {
                    x: margin + 4 + block.labelWidth + 2,
                    y: yPosition,
                    size: 9,
                    font,
                    color: textPrimary
                });
                yPosition -= 13;

                for (let li = 1; li < block.lines.length; li++) {
                    page.drawText(block.lines[li], {
                        x: margin + 4 + block.labelWidth + 2,
                        y: yPosition,
                        size: 9,
                        font,
                        color: textPrimary
                    });
                    yPosition -= 13;
                }
                yPosition -= 2;
            }

            // ================= FINAL SIGNATURE & OFFICIAL SEAL =================
            yPosition -= 6;
            drawSignatureAndSealBlock();

            // ================= PAGE NUMBERS =================
            const allPages = pdfDoc.getPages();
            const totalPages = allPages.length;
            allPages.forEach((p: any, idx: number) => {
                const pageLabel = `Page ${idx + 1} of ${totalPages}`;
                const pw = font.widthOfTextAtSize(pageLabel, 7.5);
                p.drawText(pageLabel, {
                    x: width - margin - pw,
                    y: FOOTER_HEIGHT + 5,
                    size: 7.5,
                    font,
                    color: textMuted
                });
            });

            const pdfBytes = await pdfDoc.save();
            return { pdfBuffer: Buffer.from(pdfBytes), emailSent: false };

        } catch (error: any) {
            console.error("PDF Error:", error);
            throw new Error(`Failed: ${error.message}`);
        }
    }

    private async getItemsWithDetails(items: any[]): Promise<any[]> {
        if (!items || items.length === 0) {
            return [];
        }

        const itemIds = items.map(item => item.itemId);
        const itemDetails = await AppDataSource.query(`
            SELECT id, "itemName", "itemType", "itemModel", "manufactureOrigin", "itemPrice", "itemConfigurations", warranty
            FROM rms_items
            WHERE id = ANY($1)
        `, [itemIds]);

        return items.map(item => {
            const detail = itemDetails.find((d: any) => d.id === item.itemId);
            return {
                ...item,
                itemName: item.itemName || detail?.itemName || "Unknown",
                itemType: item.itemType || detail?.itemType || "",
                itemModel: item.itemModel || detail?.itemModel || "",
                manufactureOrigin: item.manufactureOrigin || detail?.manufactureOrigin || "",
                itemPrice: item.itemPrice || detail?.itemPrice || "0",
                itemConfigurations: item.itemConfigurations || detail?.itemConfigurations || "",
                warranty: item.warranty !== undefined && item.warranty !== null && item.warranty !== ""
                    ? item.warranty
                    : detail?.warranty || ""
            };
        });
    }

    private generateHtml(quotation: any, items: any[]): string {
        return `
        <!DOCTYPE html>
        <html>
        <head>
            <title>Quotation - ${quotation.refNumber}</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 20px; }
                .company { font-size: 24px; font-weight: bold; }
                .details { margin-bottom: 20px; }
                .details p { margin: 5px 0; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                th, td { border: 1px solid #000; padding: 8px; text-align: left; }
                th { background-color: #f0f0f0; }
                .total { font-weight: bold; }
            </style>
        </head>
        <body>
            <div class="header">
                <div class="company">RMS Tech Solutions</div>
                <h2>Quotation</h2>
            </div>
            <div class="details">
                <p><strong>Ref Number:</strong> ${quotation.refNumber}</p>
                <p><strong>Company Name:</strong> ${quotation.companyName}</p>
                <p><strong>Subject:</strong> ${quotation.subject}</p>
                <p><strong>Description:</strong> ${quotation.discriptions || ''}</p>
                <p><strong>Date:</strong> ${new Date(quotation.createdAt).toLocaleDateString()}</p>
            </div>
            <table>
                <thead>
                    <tr>
                        <th>Item Name</th>
                        <th>Configuration</th>
                        <th>RMS Price</th>
                        <th>Quarterly</th>
                    </tr>
                </thead>
                <tbody>
                    ${items.map(item => `
                        <tr>
                            <td>${item.itemName}</td>
                            <td>${item.itemConfigurations}</td>
                            <td>${item.rmsPrice}</td>
                            <td>${item.quarterly || ''}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </body>
        </html>
        `;
    }

    private formatCurrency(value: number): string {
        return new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    }

    private wrapText(text: string, maxChars: number): string[] {
        const words = String(text).split(' ');
        const lines: string[] = [];
        let currentLine = '';

        for (const word of words) {
            const next = currentLine ? `${currentLine} ${word}` : word;
            if (next.length > maxChars) {
                if (currentLine) {
                    lines.push(currentLine);
                }
                currentLine = word;
                // Break long words
                if (currentLine.length > maxChars) {
                    const chunks: string[] = [];
                    for (let i = 0; i < currentLine.length; i += maxChars) {
                        chunks.push(currentLine.substring(i, i + maxChars));
                    }
                    lines.push(...chunks);
                    currentLine = '';
                }
            } else {
                currentLine = next;
            }
        }

        if (currentLine) {
            lines.push(currentLine);
        }

        return lines;
    }

    private numberToWords(amount: number): string {
        const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
        const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
        if (amount === 0) {
            return "Zero";
        }
        if (amount < 0) {
            return `Minus ${this.numberToWords(Math.abs(amount))}`;
        }

        const twoDigits = (num: number): string => {
            if (num === 0) {
                return "";
            }
            if (num < 20) {
                return ones[num];
            }
            const t = tens[Math.floor(num / 10)];
            const o = ones[num % 10];
            return o ? `${t} ${o}` : t;
        };

        const threeDigits = (num: number): string => {
            if (num === 0) {
                return "";
            }
            if (num < 100) {
                return twoDigits(num);
            }
            const h = `${ones[Math.floor(num / 100)]} Hundred`;
            const rem = twoDigits(num % 100);
            return rem ? `${h} ${rem}` : h;
        };

        const parts: string[] = [];
        const crores = Math.floor(amount / 10000000);
        const lakhs = Math.floor((amount % 10000000) / 100000);
        const thousands = Math.floor((amount % 100000) / 1000);
        const remainder = amount % 1000;

        if (crores > 0) {
            parts.push(`${this.numberToWords(crores)} Crore`);
        }
        if (lakhs > 0) {
            parts.push(`${twoDigits(lakhs)} Lakh`);
        }
        if (thousands > 0) {
            parts.push(`${twoDigits(thousands)} Thousand`);
        }
        if (remainder > 0) {
            parts.push(threeDigits(remainder));
        }

        return parts.join(" ").trim();
    }
}