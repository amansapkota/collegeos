import Qr from './Qr';
import api from '../lib/api';
import { initials } from '../lib/format';

// The card as it will be printed, drawn in the browser.
//
// Laid out at CR80 proportions (85.6 x 54 mm) and scaled as a whole, so what
// the office sees here is what comes out of the printer. It reads the same
// field lines the server computed for the PDF rather than deciding its own,
// which is what keeps the two in step.
const BASE_W = 856;
const BASE_H = 540;

function lighten(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function Lines({ lines, className = '' }) {
  return (
    <dl className={className}>
      {lines.map((l) => (
        <div key={l.key} className="mb-[14px] last:mb-0">
          <dt className="text-[15px] uppercase tracking-[0.08em] text-[#6b7385]">{l.label}</dt>
          <dd className="mt-[2px] truncate text-[22px] font-semibold text-[#1f2533]">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CardFront({ card, template, branding, width = 340 }) {
  const accent = (template && template.accent) || '#002267';
  const scale = width / BASE_W;
  const staff = card.holder_type === 'staff';
  const lines = (card.front || []).slice(0, 3);

  return (
    <div
      className="relative overflow-hidden rounded-[22px] bg-white shadow-card ring-1 ring-black/5"
      style={{ width, height: width * (BASE_H / BASE_W) }}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: BASE_W, height: BASE_H, transform: `scale(${scale})` }}>
        {/* Header band */}
        <div
          className="flex h-[112px] items-center justify-between px-[34px]"
          style={{ background: `linear-gradient(100deg, ${accent}, ${lighten(accent, 0.22)})` }}
        >
          {branding && branding.logoUrl
            ? <img src={branding.logoUrl} alt="" className="h-[40px] w-auto max-w-[190px] object-contain object-left" />
            : <span className="text-[26px] font-bold text-white/90">{initials((branding && branding.name) || 'College')}</span>}
          <div className="min-w-0 text-right">
            <p className="truncate text-[26px] font-bold uppercase tracking-[0.02em] text-white">
              {(branding && branding.name) || 'College name'}
            </p>
            <p className="text-[16px] uppercase tracking-[0.18em] text-[#dbe6ff]">
              {staff ? 'Staff identity card' : 'Student identity card'}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="flex gap-[26px] px-[34px] pt-[30px]">
          {template && template.show_photo !== false && (
            <div className="h-[196px] w-[156px] shrink-0 overflow-hidden rounded-[12px] bg-[#eef2f9] ring-1 ring-black/5">
              {card.avatar_path
                ? <img src={api.fileUrl(card.avatar_path)} alt="" className="h-full w-full object-cover" />
                : <span className="grid h-full w-full place-items-center text-[16px] tracking-[0.12em] text-[#9aa4b8]">PHOTO</span>}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[34px] font-bold leading-tight text-[#1f2533]">{card.full_name}</p>
            <Lines lines={lines} className="mt-[16px]" />
          </div>
          {template && template.show_qr !== false && (
            <div className="shrink-0 pt-[4px]">
              {card.qr
                ? <Qr code={card.qr} size={132} quiet={1} />
                : (
                  // The sample card in the designer has no real code; the space
                  // it will occupy still has to be visible.
                  <div className="grid h-[132px] w-[132px] place-items-center rounded-[6px] bg-[#eef2f9] text-[15px] tracking-[0.1em] text-[#9aa4b8]">
                    QR
                  </div>
                )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="absolute inset-x-0 bottom-0 flex h-[52px] items-center justify-between bg-[#eef2f9] px-[34px]">
          <span className="text-[17px] font-bold" style={{ color: accent }}>{card.serial}</span>
          <span className="text-[17px] text-[#6b7385]">
            {card.valid_until
              ? `Valid until ${new Date(card.valid_until).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`
              : (staff ? 'Valid while employed' : 'Valid while enrolled')}
          </span>
        </div>
      </div>
    </div>
  );
}

export function CardBack({ card, template, branding, width = 340 }) {
  const accent = (template && template.accent) || '#002267';
  const scale = width / BASE_W;
  const lines = card.back || [];
  const half = Math.ceil(lines.length / 2);
  const contact = [branding && branding.phone, branding && branding.email].filter(Boolean).join('  ·  ');

  return (
    <div
      className="relative overflow-hidden rounded-[22px] bg-white shadow-card ring-1 ring-black/5"
      style={{ width, height: width * (BASE_H / BASE_W) }}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: BASE_W, height: BASE_H, transform: `scale(${scale})` }}>
        <div className="h-[18px]" style={{ background: accent }} />
        <p className="truncate px-[34px] pt-[16px] text-[19px] font-bold uppercase tracking-[0.04em]" style={{ color: accent }}>
          {(branding && branding.name) || 'College name'}
        </p>

        <div className="grid grid-cols-2 gap-x-[24px] px-[34px] pt-[18px]">
          <Lines lines={lines.slice(0, half)} />
          <Lines lines={lines.slice(half)} />
        </div>

        <div className="absolute inset-x-0 bottom-[52px] flex items-end justify-between gap-[20px] px-[34px] pb-[10px]">
          <p className="max-w-[62%] text-[14px] leading-[1.35] text-[#6b7385]">{template && template.back_note}</p>
          {template && template.signatory && (
            <div className="text-center">
              <div className="h-px w-[190px] bg-[#d9dee8]" />
              <p className="mt-[4px] text-[15px] text-[#6b7385]">{template.signatory}</p>
            </div>
          )}
        </div>

        <div className="absolute inset-x-0 bottom-0 h-[52px] bg-[#eef2f9] px-[34px] pt-[8px]">
          <p className="truncate text-[14px] text-[#6b7385]">
            {branding && branding.address ? `${branding.name}, ${branding.address}` : (branding && branding.name)}
          </p>
          {contact && <p className="truncate text-[14px] font-semibold" style={{ color: accent }}>{contact}</p>}
        </div>
      </div>
    </div>
  );
}

export default function IdCardArt({ card, template, branding, width = 340, side = 'both' }) {
  const twoSided = template && template.two_sided;
  return (
    <div className="flex flex-wrap items-start justify-center gap-4">
      {(side === 'both' || side === 'front') && (
        <figure className="text-center">
          <CardFront card={card} template={template} branding={branding} width={width} />
          {twoSided && side === 'both' && <figcaption className="mt-2 text-[11px] uppercase tracking-wider text-ink-400">Front</figcaption>}
        </figure>
      )}
      {twoSided && (side === 'both' || side === 'back') && (
        <figure className="text-center">
          <CardBack card={card} template={template} branding={branding} width={width} />
          {side === 'both' && <figcaption className="mt-2 text-[11px] uppercase tracking-wider text-ink-400">Back</figcaption>}
        </figure>
      )}
    </div>
  );
}
