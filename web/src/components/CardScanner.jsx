import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Keyboard, ScanLine } from 'lucide-react';

// Reads a student card and hands the code up.
//
// Two ways in, because colleges have both: a USB/Bluetooth barcode scanner
// (which behaves like a keyboard and is the cheap, reliable option) and the
// device camera. The keyboard path is always on — a hidden input keeps focus,
// so a student can walk up and scan without anyone touching the screen.
export default function CardScanner({ onCode, busy, autoFocus = true, allowCamera = true }) {
  const [typed, setTyped] = useState('');
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const lastRef = useRef({ code: '', at: 0 });

  const cameraSupported = allowCamera
    && typeof window !== 'undefined'
    && 'BarcodeDetector' in window
    && navigator.mediaDevices
    && navigator.mediaDevices.getUserMedia;

  // The hidden input is the scanner's target: whenever nothing else is being
  // typed into, focus goes back to it.
  useEffect(() => {
    if (!autoFocus || camera) return undefined;
    const focus = () => {
      const active = document.activeElement;
      const typingElsewhere = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && active !== inputRef.current;
      if (!typingElsewhere && inputRef.current) inputRef.current.focus();
    };
    focus();
    const t = setInterval(focus, 1200);
    document.addEventListener('click', focus);
    return () => { clearInterval(t); document.removeEventListener('click', focus); };
  }, [autoFocus, camera]);

  const submit = (raw) => {
    const code = String(raw || '').trim();
    setTyped('');
    if (!code) return;
    // A scanner can fire twice on one swipe; ignore an identical code within
    // two seconds so one tap is never counted as two.
    const now = Date.now();
    if (code === lastRef.current.code && now - lastRef.current.at < 2000) return;
    lastRef.current = { code, at: now };
    onCode(code);
  };

  // Camera path: BarcodeDetector where the browser has it.
  useEffect(() => {
    if (!camera) return undefined;
    let raf = 0;
    let stopped = false;
    let detector;

    (async () => {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 } },
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scan = async () => {
          if (stopped) return;
          try {
            if (videoRef.current && videoRef.current.readyState >= 2) {
              const found = await detector.detect(videoRef.current);
              if (found.length) submit(found[0].rawValue);
            }
          } catch (e) { /* a dropped frame is not an error worth showing */ }
          raf = requestAnimationFrame(scan);
        };
        raf = requestAnimationFrame(scan);
      } catch (err) {
        setCameraError(err.name === 'NotAllowedError'
          ? 'Camera permission was refused. Use a scanner or type the serial instead.'
          : 'Could not start the camera on this device.');
        setCamera(false);
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  return (
    <div>
      {camera ? (
        <div className="relative overflow-hidden rounded-2xl bg-ink-950">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video ref={videoRef} className="h-56 w-full object-cover sm:h-72" muted playsInline />
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="relative h-40 w-40 rounded-2xl ring-2 ring-white/70">
              <span className="absolute inset-x-0 top-0 h-0.5 animate-[scanline_2s_ease-in-out_infinite] bg-cyanstar-400" />
            </div>
          </div>
        </div>
      ) : (
        <label className="flex cursor-text flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink-300 px-6 py-8 text-center transition hover:border-brand-400 dark:border-ink-700">
          <span className="relative grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
            <span className="absolute inset-0 rounded-2xl bg-brand-500/30 animate-pulse-ring" aria-hidden />
            <ScanLine className="relative h-7 w-7" />
          </span>
          <span className="text-sm font-medium text-ink-800 dark:text-ink-100">
            {busy ? 'Reading card…' : 'Tap or scan a card'}
          </span>
          <span className="text-xs text-ink-500">Hold the card under the scanner, or type the serial and press Enter</span>
          <input
            ref={inputRef}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(typed); } }}
            className="input mt-1 max-w-xs text-center font-mono text-sm"
            placeholder="ACO-2026-00001"
            aria-label="Card code"
            autoComplete="off"
            spellCheck="false"
          />
        </label>
      )}

      {cameraError && <p className="mt-2 text-center text-xs text-amber-600 dark:text-amber-400">{cameraError}</p>}

      {cameraSupported && (
        <div className="mt-3 flex justify-center">
          <button type="button" className="btn-secondary btn-sm" onClick={() => { setCameraError(null); setCamera((c) => !c); }}>
            {camera ? <><CameraOff /> Use a scanner instead</> : <><Camera /> Use the camera</>}
          </button>
        </div>
      )}
      {!cameraSupported && allowCamera && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-ink-400">
          <Keyboard className="h-3.5 w-3.5" /> This browser cannot scan with the camera; a USB scanner works everywhere.
        </p>
      )}
    </div>
  );
}
