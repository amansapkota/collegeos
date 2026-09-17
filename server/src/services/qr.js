'use strict';
const qrcode = require('qrcode-generator');

// A QR code is only ever a matrix of dark/light modules. Keeping it as the
// matrix means the same code can be drawn into a PDF as rectangles and sent to
// the browser as an SVG path, with no image encoding in between.
function matrix(text, ecc = 'M') {
  const q = qrcode(0, ecc); // type 0 = smallest version that fits
  q.addData(String(text));
  q.make();
  const count = q.getModuleCount();
  const rows = [];
  for (let r = 0; r < count; r += 1) {
    const row = [];
    for (let c = 0; c < count; c += 1) row.push(q.isDark(r, c));
    rows.push(row);
  }
  return { count, rows };
}

// One SVG path for the whole code: runs of dark modules in a row become a
// single rectangle, which keeps the path short enough to inline in JSON.
function svgPath(text, ecc = 'M') {
  const { count, rows } = matrix(text, ecc);
  let d = '';
  for (let r = 0; r < count; r += 1) {
    let c = 0;
    while (c < count) {
      if (!rows[r][c]) { c += 1; continue; }
      let run = 1;
      while (c + run < count && rows[r][c + run]) run += 1;
      d += `M${c} ${r}h${run}v1h-${run}z`;
      c += run;
    }
  }
  return { count, d };
}

// Draws into a pdfkit document at (x, y) with the given overall size in points.
function drawPdf(doc, text, x, y, size, ecc = 'M') {
  const { count, rows } = matrix(text, ecc);
  const cell = size / count;
  doc.save().fillColor('#000000');
  for (let r = 0; r < count; r += 1) {
    let c = 0;
    while (c < count) {
      if (!rows[r][c]) { c += 1; continue; }
      let run = 1;
      while (c + run < count && rows[r][c + run]) run += 1;
      // +0.2 closes the hairline gaps some PDF viewers render between cells.
      doc.rect(x + c * cell, y + r * cell, cell * run + 0.2, cell + 0.2).fill();
      c += run;
    }
  }
  doc.restore();
  return size;
}

module.exports = { matrix, svgPath, drawPdf };
