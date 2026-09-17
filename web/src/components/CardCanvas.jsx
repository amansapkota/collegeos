import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../lib/api';
import Qr from './Qr';

// The card as a drag-and-drop surface.
//
// Blocks are positioned in percentages of the card, so a layout keeps working
// when the card size or orientation changes. Dragging moves a block, the
// corner handle resizes it, arrow keys nudge it, and everything is clamped to
// the card so nothing can be lost off the edge.
const GRID = 1; // percent, the step everything snaps to

const round = (n) => Math.round(n / GRID) * GRID;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function blockLabel(block, fields) {
  switch (block.type) {
    case 'field': return (fields.find((f) => f.key === block.key) || {}).label || block.key;
    case 'name': return 'Holder name';
    case 'photo': return 'Photograph';
    case 'qr': return 'QR code';
    case 'logo': return 'Logo';
    case 'text': return block.text || 'Fixed text';
    case 'serial': return 'Card serial';
    case 'validity': return 'Validity';
    case 'signature': return 'Signature line';
    case 'note': return 'Terms / note';
    case 'band': return 'Coloured band';
    default: return block.type;
  }
}

// One block, drawn the way the PDF draws it.
function BlockView({ block, sample, tpl, branding, scale }) {
  const accent = tpl.accent || '#002267';
  const pt = block.fontPt * scale * 1.333; // points to CSS pixels at this scale
  const colour = block.color
    || (block.onBand ? '#ffffff' : block.accent ? accent : block.muted ? '#cfe0ff' : '#1f2533');
  const align = block.align || 'left';

  const textStyle = {
    fontSize: `${pt}px`,
    lineHeight: 1.1,
    color: colour,
    textAlign: align,
    fontWeight: block.font === 'bold' ? 700 : 400,
    width: '100%',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  };

  switch (block.type) {
    case 'band':
      return <div className="h-full w-full" style={{ background: `linear-gradient(100deg, ${accent}, ${accent}cc)` }} />;
    case 'photo':
      return (
        <div className="grid h-full w-full place-items-center overflow-hidden rounded-[3px] bg-[#eef2f9] text-[#9aa4b8]" style={{ fontSize: `${Math.max(6, pt * 0.6)}px` }}>
          {sample.avatar_path ? <img src={api.fileUrl(sample.avatar_path)} alt="" className="h-full w-full object-cover" /> : 'PHOTO'}
        </div>
      );
    case 'qr':
      return sample.qr
        ? <Qr code={sample.qr} size={9999} quiet={1} className="h-full w-full" />
        : <div className="grid h-full w-full place-items-center rounded-[2px] bg-[#eef2f9] text-[#9aa4b8]" style={{ fontSize: `${Math.max(6, pt * 0.6)}px` }}>QR</div>;
    case 'logo':
      return branding && branding.logoUrl
        ? <img src={branding.logoUrl} alt="" className="h-full w-full object-contain object-left" />
        : <div className="grid h-full w-full place-items-center rounded-[2px] bg-white/20 text-white" style={{ fontSize: `${Math.max(6, pt * 0.7)}px` }}>LOGO</div>;
    case 'name':
      return <div style={{ ...textStyle, fontWeight: 700 }}>{sample.full_name}</div>;
    case 'field': {
      const line = (sample.lines || {})[block.key];
      return (
        <div className="w-full">
          {block.label && (
            <div style={{ ...textStyle, fontSize: `${pt * 0.62}px`, color: block.onBand ? '#cfe0ff' : '#6b7385', letterSpacing: '0.04em' }}>
              {(line && line.label ? line.label : block.key).toUpperCase()}
            </div>
          )}
          <div style={{ ...textStyle, fontWeight: 700 }}>{(line && line.value) || '—'}</div>
        </div>
      );
    }
    case 'text':
      return <div style={textStyle}>{block.text || (branding && branding.name) || 'College name'}</div>;
    case 'serial':
      return <div style={{ ...textStyle, fontWeight: 700, color: block.onBand ? '#fff' : accent }}>{sample.serial}</div>;
    case 'validity':
      return <div style={{ ...textStyle, color: block.onBand ? '#dbe6ff' : '#6b7385' }}>Valid while enrolled</div>;
    case 'signature':
      return (
        <div className="flex h-full w-full flex-col justify-end">
          <div className="w-full border-t border-[#d9dee8]" />
          <div style={{ ...textStyle, textAlign: 'center', color: '#6b7385', fontSize: `${pt}px` }}>{tpl.signatory || 'Principal'}</div>
        </div>
      );
    case 'note':
      return (
        <div style={{ ...textStyle, whiteSpace: 'normal', color: '#6b7385', lineHeight: 1.3 }}>
          {tpl.back_note || 'Terms printed on the back of the card.'}
        </div>
      );
    default:
      return null;
  }
}

export default function CardCanvas({
  tpl, side, holderType, sample, branding, fields, selected, onSelect, onChange,
  width = 520, readOnly = false,
}) {
  const cardW = tpl.size.w;
  const cardH = tpl.size.h;
  const height = (width * cardH) / cardW;
  const scale = width / (cardW * 3.78); // CSS px per mm, against a 96dpi baseline
  const ref = useRef(null);
  const drag = useRef(null);
  const [dragging, setDragging] = useState(false);

  const blocks = ((tpl.layout[side] || {})[holderType]) || [];

  const update = useCallback((id, patch) => {
    onChange(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }, [blocks, onChange]);

  // Pointer drag, in percentages of the card.
  const onPointerDown = (e, block, mode) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect(block.id);
    const rect = ref.current.getBoundingClientRect();
    drag.current = {
      id: block.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      origin: { x: block.x, y: block.y, w: block.w, h: block.h },
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = ((e.clientX - d.startX) / d.rect.width) * 100;
    const dy = ((e.clientY - d.startY) / d.rect.height) * 100;

    if (d.mode === 'move') {
      update(d.id, {
        x: round(clamp(d.origin.x + dx, -2, 100 - Math.min(d.origin.w, 100))),
        y: round(clamp(d.origin.y + dy, -2, 100 - Math.min(d.origin.h, 6))),
      });
    } else {
      update(d.id, {
        w: round(clamp(d.origin.w + dx, 3, 100 - d.origin.x + 2)),
        h: round(clamp(d.origin.h + dy, 0, 100 - d.origin.y + 2)),
      });
    }
  };

  const endDrag = () => { drag.current = null; setDragging(false); };

  // Arrow keys nudge the selected block; shift makes it a bigger step.
  useEffect(() => {
    if (!selected || readOnly) return undefined;
    const onKey = (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      const step = e.shiftKey ? 5 : 1;
      const block = blocks.find((b) => b.id === selected);
      if (!block) return;
      const moves = {
        ArrowLeft: { x: clamp(block.x - step, -2, 100) },
        ArrowRight: { x: clamp(block.x + step, -2, 100) },
        ArrowUp: { y: clamp(block.y - step, -2, 100) },
        ArrowDown: { y: clamp(block.y + step, -2, 100) },
      };
      if (moves[e.key]) {
        e.preventDefault();
        update(selected, moves[e.key]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, blocks, update]);

  const bg = tpl.background && tpl.background[side];

  return (
    <div
      ref={ref}
      className="relative select-none overflow-hidden rounded-[12px] bg-white shadow-card ring-1 ring-black/10"
      style={{ width, height }}
      onPointerMove={readOnly ? undefined : onPointerMove}
      onPointerUp={readOnly ? undefined : endDrag}
      onPointerCancel={readOnly ? undefined : endDrag}
      onClick={readOnly ? undefined : () => onSelect(null)}
    >
      {bg && <img src={api.fileUrl(bg)} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />}

      {/* A faint grid while dragging, so alignment is visible. */}
      {dragging && (
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage: 'linear-gradient(to right, rgba(11,88,224,.25) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,88,224,.25) 1px, transparent 1px)',
            backgroundSize: `${width / 20}px ${height / 20}px`,
          }}
        />
      )}

      {blocks.map((block) => {
        const isSelected = selected === block.id;
        return (
          <div
            key={block.id}
            role={readOnly ? undefined : 'button'}
            tabIndex={readOnly ? undefined : 0}
            onPointerDown={readOnly ? undefined : (e) => onPointerDown(e, block, 'move')}
            onClick={readOnly ? undefined : (e) => { e.stopPropagation(); onSelect(block.id); }}
            onKeyDown={readOnly ? undefined : (e) => { if (e.key === 'Enter') onSelect(block.id); }}
            className={`absolute ${readOnly ? '' : 'cursor-move'} ${
              readOnly ? '' : isSelected ? 'ring-2 ring-brand-500' : 'ring-1 ring-transparent hover:ring-brand-400/60'
            }`}
            style={{
              left: `${block.x}%`,
              top: `${block.y}%`,
              width: `${block.w}%`,
              height: block.type === 'qr' ? `${(block.w * cardW) / cardH}%` : `${Math.max(block.h, 3)}%`,
              zIndex: block.type === 'band' ? 1 : 2,
            }}
            title={blockLabel(block, fields)}
          >
            <BlockView block={block} sample={sample} tpl={tpl} branding={branding} scale={scale} />
            {isSelected && !readOnly && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Resize"
                onPointerDown={(e) => onPointerDown(e, block, 'resize')}
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-se-resize rounded-full border-2 border-white bg-brand-600 shadow"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export { blockLabel };
