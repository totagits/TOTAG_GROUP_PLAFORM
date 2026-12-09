import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PoolClient } from 'pg';

type AcceptedQuote = {
  id: string; version: number; kind: string; accepted_at: Date; offer: string;
  buyer_id: string; buyer_name: string | null; sales_contact: string | null;
  line_items: { description: string; quantity: number; unitCents: number }[];
  total_cents: string; issued_at: Date; expires_on: string; scope: string; delivery: string; payment_terms: string;
};

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const timestamp = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const logo = ['dist/public/images/totag-logo.png', 'client/public/images/totag-logo.png', 'public/images/totag-logo.png']
  .map(path => resolve(path)).find(existsSync);

function renderAcceptedQuotation(number: string, quote: AcceptedQuote): Promise<Buffer> {
  return new Promise((resolvePdf, reject) => {
    const pdf = new PDFDocument({
      size: 'A4', margin: 42, autoFirstPage: false,
      info: { Title: `Accepted Quotation ${number}`, Author: 'TOTAG Group of Companies Ltd' },
    });
    const parts: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => parts.push(chunk));
    pdf.on('end', () => resolvePdf(Buffer.concat(parts)));
    pdf.on('error', reject);

    const left = 42;
    const width = 511;
    const ink = '#0f172a';
    const accent = '#166534';
    pdf.on('pageAdded', () => {
      if (logo) pdf.image(logo, left, 34, { fit: [45, 45] });
      const brandX = logo ? 99 : left;
      pdf.font('Helvetica-Bold').fillColor(ink).fontSize(15).text('TOTAG Group of Companies Ltd', brandX, 39);
      pdf.font('Helvetica').fontSize(9).fillColor('#475569').text('General Merchandise | Monrovia, Liberia | totaggroup.com', brandX, 61);
      pdf.moveTo(left, 85).lineTo(left + width, 85).strokeColor('#cbd5e1').stroke();
      pdf.x = left;
      pdf.y = 102;
    });
    pdf.addPage();
    pdf.font('Helvetica-Bold').fillColor(accent).fontSize(22).text('Accepted Quotation', left, pdf.y, { width });
    pdf.font('Helvetica-Bold').fillColor(ink).fontSize(12).text(number, left, pdf.y + 5, { width });
    pdf.font('Helvetica').fontSize(10);
    pdf.text(`Prepared for: ${quote.buyer_name || 'Customer'}`, left, pdf.y + 10, { width });
    if (quote.sales_contact) pdf.text(`Sales representative: ${quote.sales_contact}`, left, pdf.y + 3, { width });
    pdf.text(`Offer: ${quote.offer} | Version ${quote.version}`, left, pdf.y + 3, { width });
    pdf.text(`Issued: ${date.format(quote.issued_at)} | Accepted: ${timestamp.format(quote.accepted_at)} UTC`, left, pdf.y + 3, { width });
    pdf.text(`Valid through: ${quote.expires_on} UTC`, left, pdf.y + 3, { width });
    const handoffKind = quote.kind === 'project' ? 'Project' : 'Order';
    pdf.text(`${handoffKind} handoff reference: ${quote.id}`, left, pdf.y + 3, { width });

    const tableHeader = () => {
      if (pdf.y + 30 > pdf.page.height - 42) pdf.addPage();
      const y = pdf.y + 5;
      pdf.rect(left, y, width, 22).fill(ink);
      pdf.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff');
      pdf.text('Description', left + 8, y + 7, { width: 232, lineBreak: false });
      pdf.text('Qty', left + 248, y + 7, { width: 44, align: 'right' });
      pdf.text('Unit price', left + 296, y + 7, { width: 100, align: 'right' });
      pdf.text('Amount', left + 400, y + 7, { width: 102, align: 'right' });
      pdf.y = y + 24;
    };
    pdf.moveDown(1);
    tableHeader();
    for (const [index, item] of quote.line_items.entries()) {
      pdf.font('Helvetica').fontSize(9);
      const height = Math.max(24, pdf.heightOfString(item.description, { width: 232 }) + 14);
      if (pdf.y + height > pdf.page.height - 42) {
        pdf.addPage();
        tableHeader();
      }
      const y = pdf.y;
      pdf.rect(left, y, width, height).fill(index % 2 === 0 ? '#f1f5f9' : '#ffffff');
      pdf.font('Helvetica').fontSize(9).fillColor(ink);
      pdf.text(item.description, left + 8, y + 7, { width: 232 });
      pdf.text(String(item.quantity), left + 248, y + 7, { width: 44, align: 'right' });
      pdf.text(usd.format(item.unitCents / 100), left + 296, y + 7, { width: 100, align: 'right' });
      pdf.text(usd.format(item.unitCents * item.quantity / 100), left + 400, y + 7, { width: 102, align: 'right' });
      pdf.y = y + height;
    }
    if (pdf.y + 28 > pdf.page.height - 42) pdf.addPage();
    pdf.font('Helvetica-Bold').fontSize(12).fillColor(accent)
      .text(`Total  ${usd.format(Number(quote.total_cents) / 100)}`, left, pdf.y + 10, { align: 'right', width });

    for (const [label, value] of [
      ['Scope', quote.scope], ['Delivery or implementation', quote.delivery], ['Payment terms', quote.payment_terms],
    ]) {
      if (pdf.y + 48 > pdf.page.height - 42) pdf.addPage();
      pdf.font('Helvetica-Bold').fillColor(ink).fontSize(11).text(label, left, pdf.y + 14, { width });
      pdf.font('Helvetica').fontSize(10).text(value, left, pdf.y + 4, { width });
    }
    pdf.end();
  });
}

// The caller holds the request row lock so acceptance and archival can share the same transaction.
export async function archiveAcceptedQuotation(db: PoolClient, handoffId: string) {
  const existing = await db.query<{ quotation_number: string }>(
    'SELECT quotation_number FROM public.merchandise_accepted_quotations WHERE handoff_id=$1', [handoffId]);
  if (existing.rows[0]) return existing.rows[0].quotation_number;

  const { rows: [quote] } = await db.query<AcceptedQuote>(`SELECT h.id,h.version,h.kind,h.accepted_at,
    r.offer,r.buyer_id,a.name AS buyer_name,NULLIF(trim(concat_ws(' ',s.first_name,s.last_name)), '') AS sales_contact,
    q.line_items,q.total_cents,q.issued_at,q.expires_on::text AS expires_on,q.scope,q.delivery,q.payment_terms
    FROM public.merchandise_quote_handoffs h JOIN public.merchandise_rfqs r ON r.id=h.rfq_id
    JOIN public.merchandise_quote_versions q ON q.rfq_id=h.rfq_id AND q.version=h.version
    LEFT JOIN public.users s ON s.id=r.assigned_to
    LEFT JOIN public.customer_accounts a ON r.buyer_id='account:' || a.id::text WHERE h.id=$1`, [handoffId]);
  if (!quote) throw new Error('Accepted quotation unavailable.');
  const { rows: [{ serial_number }] } = await db.query<{ serial_number: string }>(`SELECT nextval(
    pg_get_serial_sequence('public.merchandise_accepted_quotations','serial_number')) AS serial_number`);
  const number = `TGM-Q-${quote.accepted_at.getUTCFullYear()}-${serial_number.padStart(6, '0')}`;
  const pdf = await renderAcceptedQuotation(number, quote);
  await db.query(`INSERT INTO public.merchandise_accepted_quotations(serial_number,handoff_id,quotation_number,pdf)
    VALUES ($1,$2,$3,$4)`, [serial_number, handoffId, number, pdf]);
  return number;
}
