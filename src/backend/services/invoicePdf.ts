import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { PDF_ACCENT, PDF_WHITE } from "@/backend/lib/pdfBrand";
import { LOGO_PNG_BASE64 } from "@/backend/lib/logoAsset";
import { BUSINESS_ADDRESS, BUSINESS_PHONE_PRIMARY, BUSINESS_EMAIL } from "@/frontend/lib/siteConfig";

// Portrait, receipt-style — deliberately not the membership card's
// landscape wallet layout, this is a document meant to be read top-to-
// bottom and kept/printed, not carried like a card.
const WIDTH = 420;
const HEIGHT = 460;

// White-background "professional invoice" palette — deliberately separate
// from pdfBrand's dark theme (shared with the membership card, which stays
// a dark wallet-card look on purpose). A bill is meant to look like
// something an accountant would file, not a gym membership card.
const TEXT = rgb(0.11, 0.11, 0.11);
const MUTED = rgb(0.45, 0.45, 0.45);
const BORDER = rgb(0.85, 0.85, 0.85);
const TABLE_HEAD_BG = rgb(0.96, 0.96, 0.96);

const METHOD_LABELS: Record<string, string> = { upi: "UPI", cash: "Cash", manual: "Manual" };

export type InvoiceInput = {
  invoiceNumber: string;
  paidAtIso: string;
  memberName: string;
  membershipNumber: string;
  plan: string;
  durationMonths: number;
  amount: number;
  method: "upi" | "cash" | "manual";
  nextDueDate: string;
};

export async function generateInvoicePdf(input: InvoiceInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([WIDTH, HEIGHT]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));

  page.drawRectangle({ x: 0, y: 0, width: WIDTH, height: HEIGHT, color: PDF_WHITE });

  const marginX = 36;
  let y = HEIGHT - 40;

  // Header — logo chip + company name on the left, "RECEIPT #/DATE" block
  // on the right, the way a real letterhead/invoice splits that row.
  const logoSize = 40;
  page.drawImage(logo, { x: marginX, y: y - logoSize, width: logoSize, height: logoSize });

  const brandX = marginX + logoSize + 12;
  page.drawText("FITNESS FUTURE GYM", { x: brandX, y: y - 14, size: 14, font: bold, color: TEXT });
  page.drawText("Raw Iron Culture  •  Est. 2016", { x: brandX, y: y - 28, size: 8, font: regular, color: MUTED });

  const receiptLabel = "RECEIPT #";
  const receiptLabelW = regular.widthOfTextAtSize(receiptLabel, 8);
  page.drawText(receiptLabel, { x: WIDTH - marginX - receiptLabelW, y, size: 8, font: regular, color: MUTED });
  const receiptValueW = bold.widthOfTextAtSize(input.invoiceNumber, 11);
  page.drawText(input.invoiceNumber, { x: WIDTH - marginX - receiptValueW, y: y - 14, size: 11, font: bold, color: TEXT });

  const dateValue = new Date(input.paidAtIso).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const dateValueW = regular.widthOfTextAtSize(dateValue, 9);
  page.drawText(dateValue, { x: WIDTH - marginX - dateValueW, y: y - 28, size: 9, font: regular, color: MUTED });

  y -= logoSize + 20;
  page.drawRectangle({ x: marginX, y, width: WIDTH - marginX * 2, height: 1, color: BORDER });

  // Bill to
  y -= 26;
  page.drawText("BILLED TO", { x: marginX, y, size: 8, font: regular, color: MUTED });
  y -= 18;
  page.drawText(input.memberName.toUpperCase(), { x: marginX, y, size: 15, font: bold, color: TEXT, maxWidth: WIDTH - marginX * 2 });
  y -= 15;
  page.drawText(`Membership No. ${input.membershipNumber}`, { x: marginX, y, size: 9, font: regular, color: MUTED });

  // Column-based line-item table — one row (the payment itself), but laid
  // out as a real invoice table rather than label/value pairs so it reads
  // like a professional bill, not a receipt stub.
  y -= 30;
  const tableW = WIDTH - marginX * 2;
  const cols: { label: string; width: number; align: "left" | "right" }[] = [
    { label: "DESCRIPTION", width: tableW * 0.38, align: "left" },
    { label: "DURATION", width: tableW * 0.18, align: "left" },
    { label: "METHOD", width: tableW * 0.19, align: "left" },
    { label: "AMOUNT", width: tableW * 0.25, align: "right" },
  ];
  const headH = 24;
  const rowH = 30;

  page.drawRectangle({ x: marginX, y: y - headH, width: tableW, height: headH, color: TABLE_HEAD_BG });
  page.drawRectangle({ x: marginX, y: y - headH - rowH, width: tableW, height: headH + rowH, borderColor: BORDER, borderWidth: 1 });

  const values = [
    `${input.plan} Plan`,
    `${input.durationMonths} Month${input.durationMonths === 1 ? "" : "s"}`,
    METHOD_LABELS[input.method] ?? input.method,
    `Rs. ${input.amount.toLocaleString("en-IN")}`,
  ];

  let colX = marginX;
  cols.forEach((col, i) => {
    const headW = regular.widthOfTextAtSize(col.label, 8);
    const headX = col.align === "right" ? colX + col.width - 12 - headW : colX + 12;
    page.drawText(col.label, { x: headX, y: y - headH / 2 - 3, size: 8, font: bold, color: MUTED });

    const val = values[i];
    const valW = bold.widthOfTextAtSize(val, 10);
    const valX = col.align === "right" ? colX + col.width - 12 - valW : colX + 12;
    page.drawText(val, { x: valX, y: y - headH - rowH / 2 - 3, size: 10, font: bold, color: TEXT, maxWidth: col.width - 16 });

    if (i > 0) page.drawRectangle({ x: colX, y: y - headH - rowH, width: 1, height: headH + rowH, color: BORDER });
    colX += col.width;
  });
  y -= headH + rowH + 28;

  // Total — the one accent-colored line on an otherwise neutral page, plus
  // a bordered "PAID" chip, same "one big number" treatment as before.
  const totalLabel = "TOTAL PAID";
  page.drawText(totalLabel, { x: marginX, y, size: 9, font: regular, color: MUTED });
  const totalValue = `Rs. ${input.amount.toLocaleString("en-IN")}`;
  const totalValueSize = 26;
  page.drawText(totalValue, { x: marginX, y: y - 30, size: totalValueSize, font: bold, color: PDF_ACCENT });

  const stampText = "PAID";
  const stampSize = 12;
  const stampPadX = 14;
  const stampW = bold.widthOfTextAtSize(stampText, stampSize) + stampPadX * 2;
  const stampH = 26;
  page.drawRectangle({
    x: WIDTH - marginX - stampW,
    y: y - 26,
    width: stampW,
    height: stampH,
    borderColor: PDF_ACCENT,
    borderWidth: 1.5,
  });
  page.drawText(stampText, {
    x: WIDTH - marginX - stampW + stampPadX,
    y: y - 26 + stampH / 2 - 5,
    size: stampSize,
    font: bold,
    color: PDF_ACCENT,
  });

  y -= 30 + totalValueSize + 18;
  page.drawText(`Next due date: ${input.nextDueDate}`, { x: marginX, y, size: 9, font: regular, color: MUTED });

  // Footer — positioned relative to where content actually ended rather
  // than pinned to the page bottom, so it sits right after the receipt
  // instead of leaving a dead gap (this layout's content height is fixed,
  // but staying relative costs nothing and avoids re-tuning HEIGHT by hand
  // if a field is ever added/removed above).
  const footerY = Math.max(44, y - 36);
  page.drawRectangle({ x: marginX, y: footerY + 20, width: WIDTH - marginX * 2, height: 1, color: BORDER });
  page.drawText("Thank you for training with us.", { x: marginX, y: footerY, size: 9, font: regular, color: MUTED });
  page.drawText(
    `${BUSINESS_ADDRESS.streetAddress}, ${BUSINESS_ADDRESS.addressLocality} ${BUSINESS_ADDRESS.postalCode}`,
    { x: marginX, y: footerY - 12, size: 7, font: regular, color: MUTED, maxWidth: WIDTH - marginX * 2 }
  );
  page.drawText(`${BUSINESS_PHONE_PRIMARY}  •  ${BUSINESS_EMAIL}`, {
    x: marginX,
    y: footerY - 24,
    size: 7,
    font: regular,
    color: MUTED,
  });

  return doc.save();
}
