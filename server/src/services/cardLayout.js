'use strict';
const template = require('./cardTemplate');

// Where things sit on a card.
//
// Colleges do not agree on card shape, let alone on what goes where: some
// print a wide bank-card, some a portrait lanyard card, most have artwork
// they already use. So a layout is a list of blocks with positions, and the
// PDF and the browser preview both render that same list. Positions are
// percentages of the card, which keeps a layout valid when the card size or
// orientation changes.

const SIZES = {
  cr80: { key: 'cr80', label: 'Standard card (85.6 × 54 mm)', w: 85.6, h: 54 },
  cr80_portrait: { key: 'cr80_portrait', label: 'Standard portrait (54 × 85.6 mm)', w: 54, h: 85.6 },
  cr100: { key: 'cr100', label: 'Large card (98.5 × 67 mm)', w: 98.5, h: 67 },
  cr100_portrait: { key: 'cr100_portrait', label: 'Large portrait (67 × 98.5 mm)', w: 67, h: 98.5 },
  square: { key: 'square', label: 'Square (70 × 70 mm)', w: 70, h: 70 },
};

const BLOCK_TYPES = [
  { type: 'name', label: 'Holder name' },
  { type: 'field', label: 'Detail line' },
  { type: 'photo', label: 'Photograph' },
  { type: 'qr', label: 'QR code' },
  { type: 'logo', label: 'Logo' },
  { type: 'text', label: 'Fixed text' },
  { type: 'serial', label: 'Card serial' },
  { type: 'validity', label: 'Validity' },
  { type: 'signature', label: 'Signature line' },
  { type: 'note', label: 'Terms / note' },
  { type: 'band', label: 'Coloured band' },
];

const uid = () => Math.random().toString(36).slice(2, 9);

const clampNum = (n, min, max, fallback) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
};

function size(key, custom) {
  if (key === 'custom' && custom) {
    return {
      key: 'custom',
      label: 'Custom',
      w: clampNum(custom.w, 40, 150, 85.6),
      h: clampNum(custom.h, 40, 150, 54),
    };
  }
  return SIZES[key] || SIZES.cr80;
}

// A sensible starting point, so nobody faces an empty canvas. Landscape puts
// the photo beside the details; portrait stacks them, the way a lanyard card
// reads.
function defaultLayout(side, holderType, fields, cardSize) {
  const portrait = cardSize.h > cardSize.w;
  const keys = (fields || []).slice(0, 3);

  if (side === 'back') {
    const backKeys = (fields || []).slice(0, 6);
    const rows = backKeys.map((key, i) => ({
      id: uid(),
      type: 'field',
      key,
      x: portrait ? 8 : (i % 2 === 0 ? 8 : 52),
      y: portrait ? 16 + i * 11 : 18 + Math.floor(i / 2) * 15,
      w: portrait ? 84 : 40,
      h: portrait ? 9 : 12,
      align: 'left',
      fontPt: 7,
      label: true,
    }));
    return [
      { id: uid(), type: 'band', x: 0, y: 0, w: 100, h: 4 },
      { id: uid(), type: 'text', text: '', x: 8, y: 6, w: 84, h: 7, align: 'left', fontPt: 6.5, font: 'bold', accent: true },
      ...rows,
      { id: uid(), type: 'note', x: 8, y: 74, w: 55, h: 14, align: 'left', fontPt: 4.6 },
      { id: uid(), type: 'signature', x: 66, y: 74, w: 28, h: 10, align: 'center', fontPt: 5 },
    ];
  }

  if (portrait) {
    return [
      { id: uid(), type: 'band', x: 0, y: 0, w: 100, h: 15 },
      { id: uid(), type: 'logo', x: 6, y: 3, w: 28, h: 9 },
      { id: uid(), type: 'text', text: '', x: 36, y: 4, w: 58, h: 7, align: 'right', fontPt: 7, font: 'bold', onBand: true },
      { id: uid(), type: 'photo', x: 33, y: 19, w: 34, h: 25 },
      { id: uid(), type: 'name', x: 5, y: 46, w: 90, h: 7, align: 'center', fontPt: 10.5 },
      ...keys.map((key, i) => ({
        id: uid(), type: 'field', key, x: 5, y: 55 + i * 8, w: 90, h: 7, align: 'center', fontPt: 6.8, label: true,
      })),
      { id: uid(), type: 'qr', x: 40, y: 78, w: 20, h: 0 },
      { id: uid(), type: 'serial', x: 5, y: 94, w: 44, h: 4, align: 'left', fontPt: 5.4 },
      { id: uid(), type: 'validity', x: 51, y: 94, w: 44, h: 4, align: 'right', fontPt: 5.4 },
    ];
  }

  return [
    { id: uid(), type: 'band', x: 0, y: 0, w: 100, h: 22 },
    { id: uid(), type: 'logo', x: 4, y: 5, w: 22, h: 12 },
    { id: uid(), type: 'text', text: '', x: 28, y: 4, w: 68, h: 8, align: 'right', fontPt: 7.6, font: 'bold', onBand: true },
    { id: uid(), type: 'text', text: 'IDENTITY CARD', x: 28, y: 13, w: 68, h: 5, align: 'right', fontPt: 5.2, onBand: true, muted: true },
    { id: uid(), type: 'photo', x: 4, y: 28, w: 20, h: 46 },
    { id: uid(), type: 'name', x: 28, y: 27, w: 44, h: 8, align: 'left', fontPt: 9.6 },
    ...keys.map((key, i) => ({
      id: uid(), type: 'field', key, x: 28, y: 38 + i * 12, w: 44, h: 10, align: 'left', fontPt: 7.2, label: true,
    })),
    { id: uid(), type: 'qr', x: 76, y: 30, w: 20, h: 0 },
    { id: uid(), type: 'serial', x: 4, y: 88, w: 45, h: 6, align: 'left', fontPt: 5.6 },
    { id: uid(), type: 'validity', x: 51, y: 88, w: 45, h: 6, align: 'right', fontPt: 5.6 },
  ];
}

// Anything stored has to be safe to render: unknown types, impossible
// positions and unknown field keys are dropped rather than trusted.
function sanitise(blocks, holderType) {
  const allowed = new Set(BLOCK_TYPES.map((b) => b.type));
  const knownFields = new Set((template.FIELDS[holderType] || template.FIELDS.student).map((f) => f.key));
  if (!Array.isArray(blocks)) return null;
  return blocks
    .filter((b) => b && allowed.has(b.type))
    .filter((b) => b.type !== 'field' || knownFields.has(b.key))
    .slice(0, 40)
    .map((b) => ({
      id: String(b.id || uid()).slice(0, 12),
      type: b.type,
      ...(b.type === 'field' ? { key: b.key } : {}),
      ...(b.type === 'text' ? { text: String(b.text || '').slice(0, 60) } : {}),
      x: clampNum(b.x, -5, 100, 0),
      y: clampNum(b.y, -5, 100, 0),
      w: clampNum(b.w, 2, 110, 20),
      h: clampNum(b.h, 0, 110, 8),
      align: ['left', 'center', 'right'].includes(b.align) ? b.align : 'left',
      font: b.font === 'bold' ? 'bold' : 'normal',
      fontPt: clampNum(b.fontPt, 3, 40, 7),
      label: !!b.label,
      accent: !!b.accent,
      onBand: !!b.onBand,
      muted: !!b.muted,
      color: /^#[0-9a-f]{6}$/i.test(String(b.color || '')) ? b.color : null,
    }));
}

module.exports = {
  SIZES, BLOCK_TYPES, defaultLayout, sanitise, size, uid,
};
