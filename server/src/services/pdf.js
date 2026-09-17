'use strict';
// Printable documents: invoice, receipt, transcript, payslip. Built with
// pdfkit in-process (no headless browser) so a document costs a few MB of RAM
// and a few milliseconds on this box.
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const settings = require('./settings');
const env = require('../config/env');
const qr = require('./qr');
const template = require('./cardTemplate');

const LOGO = path.join(__dirname, '..', '..', 'assets', 'logo-light.png');
// Knockout version, for the coloured band on an ID card.
const LOGO_DARK = path.join(__dirname, '..', '..', 'assets', 'logo-ondark.png');
const BRAND = '#0B58E0';
const NAVY = '#002267';
const INK = '#1f2533';
const MUTED = '#6b7385';
const LINE = '#d9dee8';

const MARGIN = 48;

// --- Formatting -------------------------------------------------------------

const npr = (n) => `NPR ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function belowHundred(n) {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`;
}

function belowThousand(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} hundred` : '', r ? belowHundred(r) : ''].filter(Boolean).join(' ');
}

// South Asian grouping (thousand, lakh, crore), which is how a receipt in
// Nepal is read aloud.
function amountInWords(amount) {
  const value = Math.round(Number(amount || 0) * 100);
  let rupees = Math.floor(value / 100);
  const paisa = value % 100;
  if (rupees === 0 && paisa === 0) return 'Zero rupees only';

  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${belowThousand(crore)} crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`);
  if (rupees) parts.push(belowThousand(rupees));

  const whole = Math.floor(value / 100);
  let words = parts.length ? `${parts.join(' ')} ${whole === 1 ? 'rupee' : 'rupees'}` : '';
  if (paisa) words += `${words ? ' and ' : ''}${belowHundred(paisa)} paisa`;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} only`;
}

// --- Page furniture ---------------------------------------------------------

// The college's uploaded logo wins over the bundled one. `own` is what tells
// the ID card whether it can be drawn straight onto the dark band (our own
// knockout logo) or needs a white chip behind it (anyone else's).
async function brandLogo() {
  const rel = await settings.get('institution.logo_file', null);
  if (rel) {
    const full = path.resolve(env.uploads.dir, String(rel));
    const root = path.resolve(env.uploads.dir);
    if ((full === root || full.startsWith(root + path.sep)) && fs.existsSync(full)) {
      return { path: full, own: false };
    }
  }
  if (fs.existsSync(LOGO)) return { path: LOGO, own: true };
  return { path: null, own: true };
}

async function brand() {
  return {
    logo: await brandLogo(),
    name: await settings.get('institution.name', 'Astra College'),
    address: await settings.get('institution.address', ''),
    phone: await settings.get('institution.phone', ''),
    email: await settings.get('institution.email', ''),
    website: await settings.get('institution.website', ''),
  };
}

function start(res, filename, title) {
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: title, Creator: 'Astra College OS' } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  return doc;
}

function header(doc, b, docTitle, meta) {
  const top = MARGIN;
  const logo = (b.logo && b.logo.path) || (fs.existsSync(LOGO) ? LOGO : null);
  if (logo) {
    try { doc.image(logo, MARGIN, top, { fit: [150, 36] }); } catch (e) { /* unreadable image */ }
  }
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15)
    .text(b.name, MARGIN + 170, top, { width: doc.page.width - MARGIN * 2 - 170, align: 'right' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5);
  const contact = [b.address, [b.phone, b.email].filter(Boolean).join('  |  '), b.website].filter(Boolean);
  for (const line of contact) {
    doc.text(line, MARGIN + 170, doc.y + 1, { width: doc.page.width - MARGIN * 2 - 170, align: 'right' });
  }

  const ruleY = Math.max(doc.y, top + 44) + 10;
  doc.rect(MARGIN, ruleY, doc.page.width - MARGIN * 2, 3).fill(BRAND);

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18).text(docTitle, MARGIN, ruleY + 18);
  if (meta && meta.length) {
    let y = ruleY + 20;
    doc.font('Helvetica').fontSize(9);
    for (const [label, value] of meta) {
      doc.fillColor(MUTED).text(label, doc.page.width - MARGIN - 230, y, { width: 100, align: 'right' });
      doc.fillColor(INK).font('Helvetica-Bold').text(String(value ?? '-'), doc.page.width - MARGIN - 122, y, { width: 122, align: 'right' });
      doc.font('Helvetica');
      y += 13;
    }
    doc.y = Math.max(y, ruleY + 46) + 12;
  } else {
    doc.y = ruleY + 54;
  }
  doc.x = MARGIN;
}

function footer(doc, note) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    // Writing inside the bottom margin makes pdfkit start a new page; lift the
    // margin while the footer is drawn and put it back afterwards.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN + 14;
    doc.moveTo(MARGIN, y - 8).lineTo(doc.page.width - MARGIN, y - 8).strokeColor(LINE).lineWidth(0.6).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text(`${note || 'Computer-generated document.'}  Generated ${new Date().toLocaleString('en-GB')}.`, MARGIN, y, { width: 380, lineBreak: false })
      .text(`Page ${i + 1} of ${range.count}`, doc.page.width - MARGIN - 80, y, { width: 80, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
}

function sectionTitle(doc, text) {
  doc.moveDown(0.6);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10.5).text(text.toUpperCase(), MARGIN, doc.y, { characterSpacing: 0.6 });
  doc.moveDown(0.35);
}

function keyValues(doc, pairs, columns = 2) {
  const width = (doc.page.width - MARGIN * 2) / columns;
  let y = doc.y;
  // Rows grow to fit their tallest value, so a long programme name that wraps
  // pushes the next row down instead of overprinting it.
  for (let i = 0; i < pairs.length; i += columns) {
    const row = pairs.slice(i, i + columns);
    let rowHeight = 0;
    row.forEach(([k, v], col) => {
      const x = MARGIN + col * width;
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(k, x, y, { width: width - 10 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(String(v ?? '-'), x, y + 10, { width: width - 10 });
      rowHeight = Math.max(rowHeight, 10 + doc.heightOfString(String(v ?? '-'), { width: width - 10 }) + 8);
    });
    y += rowHeight;
  }
  doc.y = y + 2;
  doc.x = MARGIN;
}

// columns: [{ header, width (fraction), align, key | render }]
function table(doc, columns, rows, { totals } = {}) {
  const full = doc.page.width - MARGIN * 2;
  const widths = columns.map((c) => c.width * full);
  const drawRow = (cells, { bold, fill, color } = {}) => {
    const heights = cells.map((cell, i) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
      .heightOfString(String(cell ?? ''), { width: widths[i] - 12 }));
    const h = Math.max(...heights) + 10;
    if (doc.y + h > doc.page.height - MARGIN - 30) doc.addPage();
    const y = doc.y;
    if (fill) doc.rect(MARGIN, y, full, h).fill(fill);
    let x = MARGIN;
    cells.forEach((cell, i) => {
      doc.fillColor(color || INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
        .text(String(cell ?? ''), x + 6, y + 5, { width: widths[i] - 12, align: columns[i].align || 'left' });
      x += widths[i];
    });
    doc.moveTo(MARGIN, y + h).lineTo(MARGIN + full, y + h).strokeColor(LINE).lineWidth(0.5).stroke();
    doc.y = y + h;
  };

  drawRow(columns.map((c) => c.header), { bold: true, fill: '#eef3fd', color: NAVY });
  rows.forEach((r) => drawRow(columns.map((c) => (c.render ? c.render(r) : r[c.key]))));
  (totals || []).forEach((t) => drawRow(t, { bold: true }));
  doc.x = MARGIN;
}

function stamp(doc, text, color) {
  doc.save();
  doc.rotate(-18, { origin: [doc.page.width - 150, 200] });
  doc.roundedRect(doc.page.width - 230, 170, 160, 44, 6).lineWidth(2.5).strokeColor(color).stroke();
  doc.fillColor(color).font('Helvetica-Bold').fontSize(22).text(text, doc.page.width - 230, 181, { width: 160, align: 'center' });
  doc.restore();
}

// --- Documents --------------------------------------------------------------

async function invoice(res, inv) {
  const b = await brand();
  const doc = start(res, `${inv.invoice_no}.pdf`, `Invoice ${inv.invoice_no}`);
  header(doc, b, 'Fee Invoice', [['Invoice no.', inv.invoice_no], ['Issued', date(inv.issue_date)], ['Due', date(inv.due_date)]]);
  if (inv.status === 'paid') stamp(doc, 'PAID', '#10b981');
  else if (inv.status === 'cancelled') stamp(doc, 'CANCELLED', '#ef4444');

  sectionTitle(doc, 'Billed to');
  keyValues(doc, [
    ['Student', inv.student_name], ['Admission no.', inv.admission_no],
    ['Programme', inv.program_name || '-'], ['Term', inv.term_name || '-'],
  ]);

  sectionTitle(doc, inv.title || 'Charges');
  table(doc, [
    { header: '#', width: 0.06, render: (r) => r._n },
    { header: 'Description', width: 0.54, key: 'description' },
    { header: 'Qty', width: 0.1, align: 'right', render: (r) => Number(r.quantity) },
    { header: 'Amount', width: 0.3, align: 'right', render: (r) => npr(r.amount * r.quantity) },
  ], inv.items.map((r, i) => ({ ...r, _n: i + 1 })), {
    totals: [
      ['', 'Subtotal', '', npr(inv.subtotal)],
      ...(Number(inv.discount) > 0 ? [['', 'Discount', '', `- ${npr(inv.discount)}`]] : []),
      ['', 'Total', '', npr(inv.total)],
      ['', 'Paid', '', npr(inv.paid)],
      ['', 'Balance due', '', npr(inv.balance)],
    ],
  });

  doc.moveDown(0.8).fillColor(MUTED).font('Helvetica-Oblique').fontSize(9)
    .text(`Amount due in words: ${amountInWords(inv.balance)}.`, MARGIN);

  if (inv.payments && inv.payments.length) {
    sectionTitle(doc, 'Payments received');
    table(doc, [
      { header: 'Receipt', width: 0.25, key: 'receipt_no' },
      { header: 'Date', width: 0.22, render: (r) => date(r.paid_at) },
      { header: 'Method', width: 0.23, render: (r) => r.method },
      { header: 'Amount', width: 0.3, align: 'right', render: (r) => npr(r.amount) },
    ], inv.payments.filter((p) => p.status === 'confirmed'));
  }
  if (inv.notes) {
    sectionTitle(doc, 'Notes');
    doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(inv.notes, MARGIN);
  }
  footer(doc, 'Please quote the invoice number when paying.');
  doc.end();
}

async function receipt(res, p) {
  const b = await brand();
  const doc = start(res, `${p.receipt_no}.pdf`, `Receipt ${p.receipt_no}`);
  header(doc, b, 'Payment Receipt', [['Receipt no.', p.receipt_no], ['Date', date(p.paid_at)], ['Status', p.status]]);
  if (p.status === 'refunded') stamp(doc, 'REFUNDED', '#ef4444');

  sectionTitle(doc, 'Received from');
  keyValues(doc, [
    ['Student', p.student_name], ['Admission no.', p.admission_no],
    ['Programme', p.program_name || '-'], ['Against invoice', p.invoice_no || 'Advance / general'],
  ]);

  sectionTitle(doc, 'Payment');
  keyValues(doc, [
    ['Amount', npr(p.amount)], ['Method', String(p.method).toUpperCase()],
    ['Reference', p.reference || '-'], ['Gateway transaction', p.gateway_txn || '-'],
  ]);

  doc.moveDown(0.4);
  const boxY = doc.y;
  doc.roundedRect(MARGIN, boxY, doc.page.width - MARGIN * 2, 46, 6).fill('#eef3fd');
  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('AMOUNT IN WORDS', MARGIN + 14, boxY + 9);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(amountInWords(p.amount), MARGIN + 14, boxY + 22, { width: doc.page.width - MARGIN * 2 - 28 });
  doc.y = boxY + 62;

  if (p.invoice_balance !== null && p.invoice_balance !== undefined) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(9)
      .text(`Invoice balance after this payment: ${npr(p.invoice_balance)}`, MARGIN);
  }

  doc.moveDown(3);
  const sigY = doc.y;
  doc.moveTo(doc.page.width - MARGIN - 170, sigY).lineTo(doc.page.width - MARGIN, sigY).strokeColor(LINE).stroke();
  doc.fillColor(MUTED).fontSize(8.5)
    .text(p.received_by_name ? `Received by ${p.received_by_name}` : 'Paid online', doc.page.width - MARGIN - 170, sigY + 5, { width: 170, align: 'center' });

  footer(doc, 'This receipt is valid without a signature when generated from the portal.');
  doc.end();
}

async function transcript(res, t, { official }) {
  const b = await brand();
  const s = t.student;
  const doc = start(res, `transcript-${s.admission_no}.pdf`, `Transcript ${s.full_name}`);
  header(doc, b, official ? 'Academic Transcript' : 'Grade Report (Provisional)', [
    ['Admission no.', s.admission_no], ['Issued', date(new Date())], ['CGPA', t.cgpa ?? '-'],
  ]);

  keyValues(doc, [
    ['Student', s.full_name], ['Programme', s.program_name || '-'],
    ['Registration no.', s.registration_no || '-'], ['Batch', s.batch_name || '-'],
  ]);

  const byTerm = new Map();
  for (const c of t.courses) {
    if (!byTerm.has(c.term_name)) byTerm.set(c.term_name, []);
    byTerm.get(c.term_name).push(c);
  }
  const termMeta = new Map(t.terms.map((x) => [x.term_name, x]));

  if (!byTerm.size) {
    doc.moveDown().fillColor(MUTED).font('Helvetica').fontSize(10).text('No results have been published yet.', MARGIN);
  }

  for (const [termName, courses] of byTerm) {
    sectionTitle(doc, termName);
    const meta = termMeta.get(termName) || {};
    table(doc, [
      { header: 'Code', width: 0.13, key: 'course_code' },
      { header: 'Course', width: 0.43, key: 'course_title' },
      { header: 'Credits', width: 0.1, align: 'right', render: (r) => Number(r.credit_hours) },
      { header: '%', width: 0.1, align: 'right', render: (r) => (r.percentage != null ? Number(r.percentage).toFixed(1) : '-') },
      { header: 'Grade', width: 0.12, align: 'center', render: (r) => r.grade || '-' },
      { header: 'Point', width: 0.12, align: 'right', render: (r) => (r.grade_point != null ? Number(r.grade_point).toFixed(2) : '-') },
    ], courses, {
      totals: [['', `Term GPA ${meta.gpa ?? '-'}   |   CGPA ${meta.cgpa ?? '-'}   |   Credits earned ${meta.credits_earned ?? '-'}`, '', '', '', '']],
    });
  }

  doc.moveDown(1.2).fillColor(MUTED).font('Helvetica').fontSize(8)
    .text('Grading: A+ 90-100 (4.0), A 80-89 (3.6), B+ 70-79 (3.2), B 60-69 (2.8), C+ 50-59 (2.4), C 45-49 (2.0), D+ 40-44 (1.6), F below 40 (0.0).', MARGIN);

  if (!official) stamp(doc, 'PROVISIONAL', '#f59e0b');
  footer(doc, official ? 'Verify authenticity with the examination office.' : 'Contains unpublished results; not valid as an official transcript.');
  doc.end();
}

async function payslip(res, p) {
  const b = await brand();
  const parse = (v) => {
    if (!v) return {};
    try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; }
  };
  const allowances = Object.entries(parse(p.allowances));
  const deductions = Object.entries(parse(p.deductions));

  const doc = start(res, `payslip-${p.employee_id}-${p.period_name}.pdf`, `Payslip ${p.period_name}`);
  header(doc, b, 'Payslip', [['Period', p.period_name], ['Employee ID', p.employee_id], ['Status', p.status]]);
  keyValues(doc, [
    ['Name', p.full_name], ['Designation', p.designation || '-'],
    ['Department', p.department_name || '-'], ['Days present', p.days_present ?? '-'],
  ]);

  sectionTitle(doc, 'Earnings and deductions');
  const rows = [];
  const len = Math.max(allowances.length + 1, deductions.length);
  const earnings = [['Basic salary', p.basic], ...allowances];
  for (let i = 0; i < len; i += 1) {
    rows.push({
      e: earnings[i] ? earnings[i][0] : '', ea: earnings[i] ? npr(earnings[i][1]) : '',
      d: deductions[i] ? deductions[i][0] : '', da: deductions[i] ? npr(deductions[i][1]) : '',
    });
  }
  table(doc, [
    { header: 'Earnings', width: 0.3, key: 'e' },
    { header: 'Amount', width: 0.2, align: 'right', key: 'ea' },
    { header: 'Deductions', width: 0.3, key: 'd' },
    { header: 'Amount', width: 0.2, align: 'right', key: 'da' },
  ], rows, { totals: [['Gross pay', npr(p.gross), 'Total deductions', npr(p.total_deductions)]] });

  doc.moveDown(0.8);
  const boxY = doc.y;
  doc.roundedRect(MARGIN, boxY, doc.page.width - MARGIN * 2, 50, 6).fill('#eef3fd');
  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('NET PAY', MARGIN + 14, boxY + 9);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text(npr(p.net), MARGIN + 14, boxY + 20);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(amountInWords(p.net), MARGIN + 200, boxY + 24, { width: doc.page.width - MARGIN * 2 - 214, align: 'right' });

  footer(doc, 'Confidential. Computer-generated payslip.');
  doc.end();
}

// --- ID cards ---------------------------------------------------------------
//
// Drawn at CR80 (85.6 x 54 mm), the bank-card size every card printer, holder
// and lanyard expects. Which lines appear is the college's choice, not ours:
// the template service decides, and a card may be printed one-sided or with a
// back. Sheets lay fronts and backs on alternating pages so a duplex printer
// (or a second pass through a normal one) lines them up.

const MM = 2.834645669; // points per millimetre
const CARD_W = 85.6 * MM;
const CARD_H = 54 * MM;
const CARD_R = 3.2 * MM;

function cardPhoto(doc, avatarPath, x, y, w, h) {
  const full = avatarPath ? path.join(env.uploads.dir, avatarPath) : null;
  if (full && fs.existsSync(full)) {
    try {
      doc.save().roundedRect(x, y, w, h, 4).clip();
      doc.image(full, x, y, { cover: [w, h], align: 'center', valign: 'center' });
      doc.restore();
      doc.roundedRect(x, y, w, h, 4).lineWidth(0.6).stroke('#ffffff');
      return;
    } catch (e) { /* unreadable image: fall through to the placeholder */ }
  }
  doc.save().roundedRect(x, y, w, h, 4).fill('#eef2f9');
  doc.fillColor('#9aa4b8').font('Helvetica').fontSize(6)
    .text('PHOTO', x, y + h / 2 - 3, { width: w, align: 'center' });
  doc.restore();
}

// Label above value, the way an identity document reads.
function cardLines(doc, lines, x, y, width, { gap = 13.5, labelSize = 5, valueSize = 7.2 } = {}) {
  let cursor = y;
  for (const line of lines) {
    doc.font('Helvetica').fontSize(labelSize).fillColor(MUTED)
      .text(String(line.label).toUpperCase(), x, cursor, { width, characterSpacing: 0.4, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(valueSize).fillColor(INK)
      .text(String(line.value), x, cursor + labelSize + 1.4, { width, height: valueSize + 2, ellipsis: true, lineBreak: false });
    cursor += gap;
  }
  return cursor;
}

function cardFront(doc, c, b, tpl, x, y) {
  const pad = 9;
  const accent = tpl.accent || NAVY;

  doc.save();
  doc.roundedRect(x, y, CARD_W, CARD_H, CARD_R).fill('#ffffff');

  // Header band.
  const bandH = 30;
  doc.save().roundedRect(x, y, CARD_W, CARD_H, CARD_R).clip();
  const band = doc.linearGradient(x, y, x + CARD_W, y + bandH);
  band.stop(0, accent).stop(1, shade(accent, 0.22));
  doc.rect(x, y, CARD_W, bandH).fill(band);

  const ownBrand = !b.logo || b.logo.own;
  if (ownBrand && fs.existsSync(LOGO_DARK)) {
    try { doc.image(LOGO_DARK, x + pad, y + 9, { fit: [48, 12] }); } catch (e) { /* skip */ }
  } else if (b.logo && b.logo.path) {
    doc.save().roundedRect(x + pad - 3, y + 6, 54, 18, 3).fill('#ffffff').restore();
    try { doc.image(b.logo.path, x + pad, y + 8, { fit: [48, 14] }); } catch (e) { /* skip */ }
  }
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.6)
    .text(String(b.name || '').toUpperCase(), x + pad + 54, y + 8,
      { width: CARD_W - pad * 2 - 54, align: 'right', height: 10, ellipsis: true, lineBreak: false });
  doc.font('Helvetica').fontSize(5.2).fillColor('#dbe6ff')
    .text(c.holder_type === 'staff' ? 'STAFF IDENTITY CARD' : 'STUDENT IDENTITY CARD',
      x + pad + 54, y + 18, { width: CARD_W - pad * 2 - 54, align: 'right', characterSpacing: 0.5, lineBreak: false });
  doc.restore();

  const top = y + bandH + 9;
  let textX = x + pad;
  let textW = CARD_W - pad * 2;

  if (tpl.show_photo) {
    const photoW = 22 * MM * 0.8;
    const photoH = 27 * MM * 0.8;
    cardPhoto(doc, c.avatar_path, x + pad, top, photoW, photoH);
    textX = x + pad + photoW + 8;
    textW = CARD_W - (textX - x) - pad;
  }

  const qrSize = tpl.show_qr ? 38 : 0;
  if (tpl.show_qr) textW -= qrSize + 6;

  doc.font('Helvetica-Bold').fontSize(9.6).fillColor(INK)
    .text(String(c.full_name || ''), textX, top - 1, { width: textW, height: 12, ellipsis: true, lineBreak: false });

  const lines = template.linesFor(c, (tpl.front_fields || {})[c.holder_type === 'staff' ? 'staff' : 'student']);
  cardLines(doc, lines.slice(0, 3), textX, top + 14, textW);

  if (tpl.show_qr) {
    const qrX = x + CARD_W - pad - qrSize;
    const qrY = top + 2;
    qr.drawPdf(doc, c.payload, qrX, qrY, qrSize);
  }

  // Footer strip with the serial and validity.
  const fy = y + CARD_H - 13;
  doc.save().roundedRect(x, y, CARD_W, CARD_H, CARD_R).clip();
  doc.rect(x, fy, CARD_W, 13).fill('#eef2f9');
  doc.restore();
  doc.font('Helvetica-Bold').fontSize(5.6).fillColor(accent)
    .text(c.serial, x + pad, fy + 4.2, { width: CARD_W / 2, lineBreak: false });
  doc.font('Helvetica').fontSize(5.6).fillColor(MUTED)
    .text(
      c.valid_until
        ? `Valid until ${date(c.valid_until)}`
        : (c.holder_type === 'staff' ? 'Valid while employed' : 'Valid while enrolled'),
      x + CARD_W / 2 - pad, fy + 4.2, { width: CARD_W / 2, align: 'right', lineBreak: false },
    );

  doc.roundedRect(x, y, CARD_W, CARD_H, CARD_R).lineWidth(0.5).stroke(LINE);
  doc.restore();
}

function cardBack(doc, c, b, tpl, x, y) {
  const pad = 9;
  const accent = tpl.accent || NAVY;

  doc.save();
  doc.roundedRect(x, y, CARD_W, CARD_H, CARD_R).fill('#ffffff');

  // A thin accent rule instead of a full band: the back is for reading.
  doc.save().roundedRect(x, y, CARD_W, CARD_H, CARD_R).clip();
  doc.rect(x, y, CARD_W, 5).fill(accent);
  doc.restore();

  doc.font('Helvetica-Bold').fontSize(6).fillColor(accent)
    .text(String(b.name || '').toUpperCase(), x + pad, y + 10,
      { width: CARD_W - pad * 2, height: 8, ellipsis: true, lineBreak: false });

  const lines = template.linesFor(c, (tpl.back_fields || {})[c.holder_type === 'staff' ? 'staff' : 'student']);
  const colW = (CARD_W - pad * 2 - 6) / 2;
  const left = lines.slice(0, Math.ceil(lines.length / 2));
  const right = lines.slice(Math.ceil(lines.length / 2));
  cardLines(doc, left, x + pad, y + 21, colW, { gap: 12.5, valueSize: 6.6 });
  cardLines(doc, right, x + pad + colW + 6, y + 21, colW, { gap: 12.5, valueSize: 6.6 });

  // Terms, signature and the return address.
  const noteY = y + CARD_H - 34;
  if (tpl.back_note) {
    doc.font('Helvetica').fontSize(4.6).fillColor(MUTED)
      .text(String(tpl.back_note), x + pad, noteY, { width: CARD_W - pad * 2 - 62, height: 16, ellipsis: true });
  }

  if (tpl.signatory) {
    const sx = x + CARD_W - pad - 58;
    doc.moveTo(sx, noteY + 10).lineTo(sx + 58, noteY + 10).lineWidth(0.5).stroke(LINE);
    doc.font('Helvetica').fontSize(5).fillColor(MUTED)
      .text(String(tpl.signatory), sx, noteY + 12, { width: 58, align: 'center', lineBreak: false });
  }

  const contact = [b.phone, b.email].filter(Boolean).join('  ·  ');
  const fy = y + CARD_H - 13;
  doc.save().roundedRect(x, y, CARD_W, CARD_H, CARD_R).clip();
  doc.rect(x, fy, CARD_W, 13).fill('#eef2f9');
  doc.restore();
  doc.font('Helvetica').fontSize(4.8).fillColor(MUTED)
    .text(b.address ? `${b.name}, ${b.address}` : String(b.name || ''), x + pad, fy + 3,
      { width: CARD_W - pad * 2, height: 6, ellipsis: true, lineBreak: false });
  if (contact) {
    doc.font('Helvetica-Bold').fontSize(4.8).fillColor(accent)
      .text(contact, x + pad, fy + 8, { width: CARD_W - pad * 2, height: 6, ellipsis: true, lineBreak: false });
  }

  doc.roundedRect(x, y, CARD_W, CARD_H, CARD_R).lineWidth(0.5).stroke(LINE);
  doc.restore();
}

// Lightens a hex colour towards white, for the header gradient.
function shade(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const bl = mix(n & 255);
  return `#${((r << 16) | (g << 8) | bl).toString(16).padStart(6, '0')}`;
}

function cutMarks(doc, x, y) {
  doc.save().lineWidth(0.3).strokeColor('#b9c2d4');
  const t = 6;
  for (const [cx, cy] of [[x, y], [x + CARD_W, y], [x, y + CARD_H], [x + CARD_W, y + CARD_H]]) {
    doc.moveTo(cx - t, cy).lineTo(cx - 2, cy).stroke();
    doc.moveTo(cx + 2, cy).lineTo(cx + t, cy).stroke();
    doc.moveTo(cx, cy - t).lineTo(cx, cy - 2).stroke();
    doc.moveTo(cx, cy + 2).lineTo(cx, cy + t).stroke();
  }
  doc.restore();
}

// One card at its own page size: what a card printer wants. Two-sided cards
// get a second page for the back.
async function idCard(res, card, tpl) {
  const b = await brand();
  const doc = new PDFDocument({
    size: [CARD_W, CARD_H], margin: 0, bufferPages: true,
    info: { Title: `ID card ${card.serial}`, Creator: 'Astra College OS' },
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="id-card-${String(card.holder_ref || card.serial).replace(/[^A-Za-z0-9._-]/g, '_')}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  cardFront(doc, card, b, tpl, 0, 0);
  if (tpl.two_sided) {
    doc.addPage({ size: [CARD_W, CARD_H], margin: 0 });
    cardBack(doc, card, b, tpl, 0, 0);
  }
  doc.end();
}

// Many cards on A4. With backs, each sheet of fronts is followed by a sheet of
// backs in mirrored column order, so feeding the stack through again prints
// each back behind its own front.
async function idCardSheet(res, cards, tpl) {
  const b = await brand();
  const doc = start(res, `id-cards-${new Date().toISOString().slice(0, 10)}.pdf`, 'ID cards');

  const cols = 2;
  const rows = 5;
  const perPage = cols * rows;
  const gapX = 18;
  const gapY = 12;
  const totalW = cols * CARD_W + (cols - 1) * gapX;
  const left = (doc.page.width - totalW) / 2;
  const top = 36;

  const position = (slot, mirrored) => {
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const placedCol = mirrored ? cols - 1 - col : col;
    return [left + placedCol * (CARD_W + gapX), top + row * (CARD_H + gapY)];
  };

  for (let page = 0; page * perPage < cards.length; page += 1) {
    const slice = cards.slice(page * perPage, (page + 1) * perPage);
    if (page > 0) doc.addPage();
    slice.forEach((c, i) => {
      const [x, y] = position(i, false);
      cutMarks(doc, x, y);
      cardFront(doc, c, b, tpl, x, y);
    });

    if (tpl.two_sided) {
      doc.addPage();
      doc.font('Helvetica').fontSize(7).fillColor(MUTED)
        .text('Backs — print on the reverse of the previous sheet', 36, 18, { width: doc.page.width - 72, align: 'center' });
      slice.forEach((c, i) => {
        const [x, y] = position(i, true);
        cutMarks(doc, x, y);
        cardBack(doc, c, b, tpl, x, y);
      });
    }
  }

  footer(doc, `${cards.length} card(s)${tpl.two_sided ? ' · fronts and backs on alternating sheets' : ''} · cut along the marks`);
  doc.end();
}

module.exports = { invoice, receipt, transcript, payslip, idCard, idCardSheet, amountInWords };
