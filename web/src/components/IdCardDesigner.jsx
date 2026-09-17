import { useEffect, useRef, useState } from 'react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import CardCanvas, { blockLabel } from './CardCanvas';
import {
  Modal, Field, Input, Textarea, Select, Checkbox, Spinner, Loading, useToast, Badge,
} from './ui';

import {
  RotateCcw, Save, Upload, Sparkles, Info, Plus, Trash2, Image, X, MoveHorizontal,
} from 'lucide-react';

// Sample values, so the canvas shows a full card before anyone is issued one.
// Plainly made up: nothing here is presented as a real record.
const SAMPLE_VALUES = {
  admission_no: '2026-0001', roll_no: '14', program: 'BSc CSIT',
  batch_section: '2026 Intake · A', dob: '02 Jan 2008', blood_group: 'B+',
  phone: '98XXXXXXXX', email: 'student@college.edu.np', address: 'Kathmandu, Nepal',
  emergency_contact: 'Parent · 98XXXXXXXX', guardian: 'Sample Guardian', valid_until: 'While enrolled',
  employee_id: 'EMP0007', designation: 'Assistant Professor', department: 'Computer Science',
  staff_type: 'faculty', join_date: '01 Jul 2021',
};

const newId = () => Math.random().toString(36).slice(2, 9);

export default function IdCardDesigner({ open, onClose, holderType, onSaved }) {
  const toast = useToast();
  const { branding } = useAuth();
  const [data, setData] = useState(null);
  const [tpl, setTpl] = useState(null);
  const [side, setSide] = useState('front');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const cardFileRef = useRef(null);
  const bgFileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setSide('front');
    api.get('/cards/template')
      .then((res) => { setData(res); setTpl(res.template); })
      .catch((err) => toast.error(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const type = holderType === 'staff' ? 'staff' : 'student';
  const fields = data ? data.fields[type] : [];
  const blocks = tpl ? ((tpl.layout[side] || {})[type] || []) : [];
  const current = blocks.find((b) => b.id === selected) || null;

  const sample = {
    full_name: type === 'staff' ? 'Sample Staff Member' : 'Sample Student',
    serial: 'ACO-2026-00042',
    avatar_path: null,
    qr: null,
    lines: Object.fromEntries(fields.map((f) => [f.key, { label: f.label, value: SAMPLE_VALUES[f.key] || '—' }])),
  };

  const setBlocks = (next) => {
    setTpl((t) => ({
      ...t,
      layout: { ...t.layout, [side]: { ...t.layout[side], [type]: next } },
    }));
  };

  const addBlock = (blockType) => {
    const base = {
      id: newId(), type: blockType, x: 10, y: 40, w: 30, h: 10, align: 'left', font: 'normal', fontPt: 7, label: true,
    };
    const presets = {
      photo: { w: 20, h: 40 }, qr: { w: 20, h: 0 }, band: { x: 0, y: 0, w: 100, h: 20 },
      logo: { w: 22, h: 12 }, name: { w: 45, h: 8, fontPt: 9.5 }, note: { w: 55, h: 14, fontPt: 4.6 },
      signature: { w: 28, h: 10, fontPt: 5, align: 'center' },
    };
    const block = { ...base, ...(presets[blockType] || {}) };
    if (blockType === 'field') {
      const used = new Set(blocks.filter((b) => b.type === 'field').map((b) => b.key));
      const free = fields.find((f) => !used.has(f.key)) || fields[0];
      if (!free) return;
      block.key = free.key;
    }
    if (blockType === 'text') block.text = 'Text';
    setBlocks([...blocks, block]);
    setSelected(block.id);
  };

  const patch = (changes) => {
    if (!current) return;
    setBlocks(blocks.map((b) => (b.id === current.id ? { ...b, ...changes } : b)));
  };

  const removeBlock = () => {
    if (!current) return;
    setBlocks(blocks.filter((b) => b.id !== current.id));
    setSelected(null);
  };

  // Reading the college's existing card. The proposal is loaded for review;
  // nothing is saved until the person saves it, so a misread is harmless.
  const readExisting = async (file) => {
    if (!file) return;
    setReading(true);
    setReadNote(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('holder_type', type);
      const res = await api.upload('/cards/template/from-image', fd);
      setTpl(res.proposal);
      setReadNote(res.notes || 'Design read from your card. Check it, then save.');
      toast.success('Design read — review it before saving');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReading(false);
      if (cardFileRef.current) cardFileRef.current.value = '';
    }
  };

  const uploadBackground = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('side', side);
      const res = await api.upload('/cards/template/background', fd);
      setTpl(res.template);
      toast.success('Artwork set — drag the details into place over it');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      if (bgFileRef.current) bgFileRef.current.value = '';
    }
  };

  const removeBackground = async () => {
    setBusy(true);
    try {
      const res = await api.del(`/cards/template/background/${side}`);
      setTpl(res.template);
      toast.success('Artwork removed');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const changeSize = (key) => {
    const found = (data.sizes || []).find((s) => s.key === key);
    if (found) setTpl((t) => ({ ...t, size: found }));
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put('/cards/template', {
        two_sided: tpl.two_sided,
        show_photo: tpl.show_photo,
        show_qr: tpl.show_qr,
        accent: tpl.accent,
        signatory: tpl.signatory,
        back_note: tpl.back_note,
        size: tpl.size.key,
        custom_size: tpl.size.key === 'custom' ? { w: tpl.size.w, h: tpl.size.h } : undefined,
        layout: tpl.layout,
      });
      setTpl(res.template);
      toast.success('Card design saved — new prints use it straight away');
      if (onSaved) onSaved(res.template);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetSide = () => {
    setTpl((t) => ({
      ...t,
      layout: { ...t.layout, [side]: { ...t.layout[side], [type]: [] } },
    }));
    setSelected(null);
    toast.success('Cleared — add blocks, or close without saving to keep the old design');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={`Card design · ${type === 'staff' ? 'staff' : 'students'}`}
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={resetSide}>
            <RotateCcw /> Clear this side
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy || !tpl}>
            {busy ? <Spinner className="h-4 w-4" /> : <Save />} Save design
          </button>
        </>
      )}
    >
      {!tpl ? <Loading rows={6} /> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          {/* Canvas -------------------------------------------------------- */}
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-ink-200 p-0.5 dark:border-white/10">
                {['front', 'back'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={s === 'back' && !tpl.two_sided}
                    onClick={() => { setSide(s); setSelected(null); }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition disabled:opacity-40 ${
                      side === s ? 'bg-brand-600 text-white' : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <Select
                aria-label="Card size"
                value={tpl.size.key}
                onChange={(e) => changeSize(e.target.value)}
                options={(data.sizes || []).map((s) => ({ value: s.key, label: s.label }))}
                className="w-auto"
              />
              <span className="text-xs text-ink-500">{tpl.size.w} × {tpl.size.h} mm</span>
            </div>

            <div className="flex justify-center rounded-2xl bg-ink-100/60 p-5 dark:bg-white/[0.03]">
              <CardCanvas
                tpl={tpl}
                side={side}
                holderType={type}
                sample={sample}
                branding={branding}
                fields={fields}
                selected={selected}
                onSelect={setSelected}
                onChange={setBlocks}
                width={tpl.size.w >= tpl.size.h ? 520 : 330}
              />
            </div>

            <p className="mt-2 flex items-center justify-center gap-2 text-[11px] text-ink-500">
              <MoveHorizontal className="h-3.5 w-3.5" />
              Drag to move, pull the blue corner to resize, arrow keys to nudge
            </p>

            {/* Add blocks */}
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-400">Add to this side</p>
              <div className="flex flex-wrap gap-2">
                {(data.blockTypes || []).map((b) => (
                  <button
                    key={b.type}
                    type="button"
                    onClick={() => addBlock(b.type)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 py-1.5 text-xs font-medium text-ink-600 transition hover:border-brand-400 hover:text-brand-700 dark:border-white/10 dark:text-ink-300"
                  >
                    <Plus className="h-3.5 w-3.5" /> {b.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Artwork */}
            <div className="mt-5 rounded-xl border border-ink-200 p-4 dark:border-white/10">
              <p className="flex items-center gap-2 text-sm font-medium text-ink-800 dark:text-ink-100">
                <Image className="h-4 w-4" /> Background artwork · {side}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                Already have a printed design? Put the artwork itself here and arrange the details over it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => bgFileRef.current && bgFileRef.current.click()}>
                  <Upload /> {tpl.background && tpl.background[side] ? 'Replace artwork' : 'Upload artwork'}
                </button>
                {tpl.background && tpl.background[side] && (
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={removeBackground}>
                    <X /> Remove
                  </button>
                )}
                <input ref={bgFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadBackground(e.target.files && e.target.files[0])} />
              </div>
            </div>

            {/* Read an existing card */}
            <div className="mt-4 rounded-xl border border-ai-500/25 bg-ai-500/[0.06] p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-ink-800 dark:text-ink-100">
                <Sparkles className="h-4 w-4 text-ai-500" /> Copy the card you already issue
              </p>
              <p className="mt-1 text-xs text-ink-600 dark:text-ink-300">
                Upload a photo of your current card and its colours, details and sides are read into this
                editor for you to check. Needs the AI key in Settings.
              </p>
              <div className="mt-3">
                <button type="button" className="btn-secondary btn-sm" disabled={reading} onClick={() => cardFileRef.current && cardFileRef.current.click()}>
                  {reading ? <Spinner className="h-4 w-4" /> : <Upload />} {reading ? 'Reading the card…' : 'Upload our card'}
                </button>
                <input ref={cardFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => readExisting(e.target.files && e.target.files[0])} />
              </div>
              {readNote && (
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-ink-600 dark:bg-white/[0.04] dark:text-ink-300">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {readNote}
                </p>
              )}
            </div>
          </div>

          {/* Properties ----------------------------------------------------- */}
          <div className="space-y-5 lg:sticky lg:top-2 lg:self-start">
            {current ? (
              <div className="rounded-xl border border-ink-200 p-4 dark:border-white/10">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-ink-900 dark:text-white">{blockLabel(current, fields)}</p>
                  <button type="button" className="btn-icon text-red-600" onClick={removeBlock} aria-label="Remove block">
                    <Trash2 />
                  </button>
                </div>

                <div className="space-y-3">
                  {current.type === 'field' && (
                    <Field label="Which detail">
                      <Select
                        value={current.key}
                        onChange={(e) => patch({ key: e.target.value })}
                        options={fields.map((f) => ({ value: f.key, label: f.label }))}
                      />
                    </Field>
                  )}
                  {current.type === 'text' && (
                    <Field label="Text" hint="Leave empty to print the college name.">
                      <Input value={current.text || ''} onChange={(e) => patch({ text: e.target.value })} />
                    </Field>
                  )}
                  {!['band', 'photo', 'qr', 'logo'].includes(current.type) && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Size (pt)">
                          <Input type="number" min="3" max="40" step="0.5" value={current.fontPt} onChange={(e) => patch({ fontPt: Number(e.target.value) })} />
                        </Field>
                        <Field label="Align">
                          <Select
                            value={current.align}
                            onChange={(e) => patch({ align: e.target.value })}
                            options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]}
                          />
                        </Field>
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <Checkbox label="Bold" checked={current.font === 'bold'} onChange={(e) => patch({ font: e.target.checked ? 'bold' : 'normal' })} />
                        <Checkbox label="On a coloured band" checked={!!current.onBand} onChange={(e) => patch({ onBand: e.target.checked })} />
                        {current.type === 'field' && (
                          <Checkbox label="Show the label" checked={!!current.label} onChange={(e) => patch({ label: e.target.checked })} />
                        )}
                      </div>
                    </>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="X (%)"><Input type="number" value={current.x} onChange={(e) => patch({ x: Number(e.target.value) })} /></Field>
                    <Field label="Y (%)"><Input type="number" value={current.y} onChange={(e) => patch({ y: Number(e.target.value) })} /></Field>
                    <Field label="Width (%)"><Input type="number" value={current.w} onChange={(e) => patch({ w: Number(e.target.value) })} /></Field>
                    {current.type !== 'qr' && (
                      <Field label="Height (%)"><Input type="number" value={current.h} onChange={(e) => patch({ h: Number(e.target.value) })} /></Field>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-ink-300 p-4 text-center text-xs text-ink-500 dark:border-white/10">
                Select something on the card to change it, or add a block below the canvas.
              </div>
            )}

            <div className="space-y-3 rounded-xl border border-ink-200 p-4 dark:border-white/10">
              <p className="text-sm font-medium text-ink-900 dark:text-white">Whole card</p>
              <Field label="Accent colour">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={tpl.accent}
                    onChange={(e) => setTpl({ ...tpl, accent: e.target.value })}
                    className="h-9 w-11 cursor-pointer rounded-lg border border-ink-200 bg-transparent dark:border-white/10"
                    aria-label="Accent colour"
                  />
                  <Input value={tpl.accent} onChange={(e) => setTpl({ ...tpl, accent: e.target.value })} className="font-mono" />
                </div>
              </Field>
              <Field label="Signature line"><Input value={tpl.signatory || ''} onChange={(e) => setTpl({ ...tpl, signatory: e.target.value })} placeholder="Principal" /></Field>
              <Field label="Wording on the back"><Textarea rows={3} value={tpl.back_note || ''} onChange={(e) => setTpl({ ...tpl, back_note: e.target.value })} /></Field>
              <div className="space-y-2 pt-1">
                <Checkbox label="Print a back side" checked={!!tpl.two_sided} onChange={(e) => { setTpl({ ...tpl, two_sided: e.target.checked }); if (!e.target.checked) setSide('front'); }} />
                <Checkbox label="Show photographs" checked={tpl.show_photo !== false} onChange={(e) => setTpl({ ...tpl, show_photo: e.target.checked })} />
                <Checkbox label="Show QR codes" checked={tpl.show_qr !== false} onChange={(e) => setTpl({ ...tpl, show_qr: e.target.checked })} />
              </div>
              {tpl.show_qr === false && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  Without a QR code the card cannot be tapped for attendance.
                </p>
              )}
              <p className="text-[11px] text-ink-500">
                <Badge tone="gray">{blocks.length} blocks</Badge> on this side. A detail with nothing in the
                record is left off the printed card.
              </p>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
