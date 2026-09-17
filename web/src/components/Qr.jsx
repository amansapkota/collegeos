// Draws a QR code the server encoded. The matrix comes from the API as one
// SVG path plus its module count, so the browser never has to carry a QR
// encoder and what is shown on screen is exactly what is printed on the card.
export default function Qr({ code, size = 160, className = '', quiet = 2, label = 'Card QR code' }) {
  if (!code || !code.d) {
    return (
      <div
        className={`grid place-items-center rounded-lg bg-ink-100 text-[11px] text-ink-400 dark:bg-white/[0.06] ${className}`}
        style={{ width: size, height: size }}
      >
        No code
      </div>
    );
  }
  const total = code.count + quiet * 2;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={total} height={total} fill="#ffffff" />
      <g transform={`translate(${quiet} ${quiet})`} fill="#0b0d12">
        <path d={code.d} />
      </g>
    </svg>
  );
}
