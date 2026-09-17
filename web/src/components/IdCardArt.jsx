import CardCanvas from './CardCanvas';

// A real card, drawn from the same layout the PDF prints and the designer
// edits. Read-only: nothing here can be dragged.
function toSample(card) {
  const lines = {};
  for (const line of [...(card.front || []), ...(card.back || [])]) {
    lines[line.key] = { label: line.label, value: line.value };
  }
  return {
    full_name: card.full_name,
    serial: card.serial,
    avatar_path: card.avatar_path,
    qr: card.qr,
    valid_until: card.valid_until,
    lines,
  };
}

export function CardSide({ card, template, branding, side, width = 340 }) {
  if (!template || !template.layout) return null;
  return (
    <CardCanvas
      tpl={template}
      side={side}
      holderType={card.holder_type === 'staff' ? 'staff' : 'student'}
      sample={toSample(card)}
      branding={branding}
      fields={[]}
      selected={null}
      onSelect={() => {}}
      onChange={() => {}}
      width={width}
      readOnly
    />
  );
}

export default function IdCardArt({ card, template, branding, width = 340, side = 'both' }) {
  const twoSided = template && template.two_sided;
  return (
    <div className="flex flex-wrap items-start justify-center gap-4">
      {(side === 'both' || side === 'front') && (
        <figure className="text-center">
          <CardSide card={card} template={template} branding={branding} side="front" width={width} />
          {twoSided && side === 'both' && <figcaption className="mt-2 text-[11px] uppercase tracking-wider text-ink-400">Front</figcaption>}
        </figure>
      )}
      {twoSided && (side === 'both' || side === 'back') && (
        <figure className="text-center">
          <CardSide card={card} template={template} branding={branding} side="back" width={width} />
          {side === 'both' && <figcaption className="mt-2 text-[11px] uppercase tracking-wider text-ink-400">Back</figcaption>}
        </figure>
      )}
    </div>
  );
}
