import { useEffect, useRef, useState } from 'react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import IdCardArt from './IdCardArt';
import {
  Modal, Field, Input, Textarea, Checkbox, Spinner, Loading, useToast, Badge,
} from './ui';

import {
  RotateCcw, Save, Upload, Sparkles, Info,
} from 'lucide-react';

const MAX_FRONT = 3;
const MAX_BACK = 6;

// A sample card, so the preview shows a full layout before anyone is issued
// one. Clearly made-up values: nothing here is presented as a real record.
const SAMPLE = {
  student: {
    holder_type: 'student',
    full_name: 'Sample Student',
    serial: 'ACO-2026-00042',
    valid_until: null,
    avatar_path: null,
    qr: null,
  },
  staff: {
    holder_type: 'staff',
    full_name: 'Sample Staff Member',
    serial: 'ACO-2026-00043',
    valid_until: null,
    avatar_path: null,
    qr: null,
  },
};
const SAMPLE_VALUES = {
  admission_no: '2026-0001', roll_no: '14', program: 'BSc Computer Science and IT',
  batch_section: '2026 Intake · A', dob: '02 Jan 2008', blood_group: 'B+',
  phone: '98XXXXXXXX', email: 'student@college.edu.np', address: 'Kathmandu, Nepal',
  emergency_contact: 'Parent · 98XXXXXXXX', guardian: 'Sample Guardian', valid_until: 'While enrolled',
  employee_id: 'EMP0007', designation: 'Assistant Professor', department: 'Computer Science',
  staff_type: 'faculty', join_date: '01 Jul 2021',
};

export default function IdCardDesigner({ open, onClose, holderType, onSaved }) {
  const toast = useToast();
  const { branding } = useAuth();
  const [data, setData] = useState(null);
  const [tpl, setTpl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    api.get('/cards/template')
      .then((res) => { setData(res); setTpl(res.template); })
      .catch((err) => toast.error(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const type = holderType === 'staff' ? 'staff' : 'student';
  const fields = data ? data.fields[type] : [];

  const toggleField = (where, key) => {
    const limit = where === 'front_fields' ? MAX_FRONT : MAX_BACK;
    setTpl((t) => {
      const current = t[where][type];
      const next = current.includes(key)
        ? current.filter((k) => k !== key)
        : [...current, key].slice(0, limit);
      return { ...t, [where]: { ...t[where], [type]: next } };
    });
  };

  // Reading the college's existing card and proposing a design from it. The
  // proposal is loaded into the editor for review; nothing is saved until the
  // person clicks save, so a misread is harmless.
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
      toast.success('Design read from the picture — review it before saving');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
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
        front_fields: tpl.front_fields,
        back_fields: tpl.back_fields,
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

  // The preview needs the same {label, value} lines the server builds.
  const previewCard = tpl ? {
    ...SAMPLE[type],
    front: tpl.front_fields[type].map((key) => ({
      key,
      label: (fields.find((f) => f.key === key) || {}).label || key,
      value: SAMPLE_VALUES[key] || '—',
    })),
    back: tpl.back_fields[type].map((key) => ({
      key,
      label: (fields.find((f) => f.key === key) || {}).label || key,
      value: SAMPLE_VALUES[key] || '—',
    })),
  } : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={`Card design · ${type === 'staff' ? 'staff' : 'students'}`}
      footer={(
        <>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setTpl((t) => ({
              ...t,
              ...data.defaults,
              front_fields: { ...data.defaults.front_fields },
              back_fields: { ...data.defaults.back_fields },
            }))}
          >
            <RotateCcw /> Reset to default
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy || !tpl}>
            {busy ? <Spinner className="h-4 w-4" /> : <Save />} Save design
          </button>
        </>
      )}
    >
      {!tpl ? <Loading rows={5} /> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Controls */}
          <div className="space-y-5">
            <div className="rounded-xl border border-ai-500/25 bg-ai-500/[0.06] p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-ink-800 dark:text-ink-100">
                <Sparkles className="h-4 w-4 text-ai-500" /> Already have a card?
              </p>
              <p className="mt-1 text-xs text-ink-600 dark:text-ink-300">
                Upload a photo or scan of your current ID card and the design is read from it — colours, which
                details you print, one side or two. You review it here before anything is saved.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className="btn-secondary btn-sm" disabled={reading} onClick={() => fileRef.current && fileRef.current.click()}>
                  {reading ? <Spinner className="h-4 w-4" /> : <Upload />} {reading ? 'Reading the card…' : 'Upload our card'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => readExisting(e.target.files && e.target.files[0])}
                />
              </div>
              {readNote && (
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-ink-600 dark:bg-white/[0.04] dark:text-ink-300">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {readNote}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Accent colour" hint="Used for the header band and the highlights.">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={tpl.accent}
                    onChange={(e) => setTpl({ ...tpl, accent: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-ink-200 bg-transparent dark:border-white/10"
                    aria-label="Accent colour"
                  />
                  <Input value={tpl.accent} onChange={(e) => setTpl({ ...tpl, accent: e.target.value })} className="font-mono" />
                </div>
              </Field>
              <Field label="Signature line" hint="Left empty, no signature line is printed.">
                <Input value={tpl.signatory || ''} onChange={(e) => setTpl({ ...tpl, signatory: e.target.value })} placeholder="Principal" />
              </Field>
            </div>

            <div className="flex flex-wrap gap-5">
              <Checkbox label="Print a back side" checked={!!tpl.two_sided} onChange={(e) => setTpl({ ...tpl, two_sided: e.target.checked })} />
              <Checkbox label="Show the photo" checked={tpl.show_photo !== false} onChange={(e) => setTpl({ ...tpl, show_photo: e.target.checked })} />
              <Checkbox label="Show the QR code" checked={tpl.show_qr !== false} onChange={(e) => setTpl({ ...tpl, show_qr: e.target.checked })} />
            </div>
            {tpl.show_qr === false && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                Without the QR code the card cannot be tapped for attendance — it becomes an identity card only.
              </p>
            )}

            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink-800 dark:text-ink-100">
                Front of the card
                <Badge tone={tpl.front_fields[type].length >= MAX_FRONT ? 'amber' : 'gray'}>
                  {tpl.front_fields[type].length} of {MAX_FRONT}
                </Badge>
              </p>
              <p className="mb-2.5 text-xs text-ink-500">The name is always printed. Choose up to three more lines.</p>
              <div className="flex flex-wrap gap-2">
                {fields.map((f) => {
                  const on = tpl.front_fields[type].includes(f.key);
                  const full = !on && tpl.front_fields[type].length >= MAX_FRONT;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      disabled={full}
                      onClick={() => toggleField('front_fields', f.key)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        on
                          ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                          : 'border-ink-200 text-ink-600 hover:border-ink-300 disabled:opacity-40 dark:border-white/10 dark:text-ink-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {tpl.two_sided && (
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink-800 dark:text-ink-100">
                  Back of the card
                  <Badge tone={tpl.back_fields[type].length >= MAX_BACK ? 'amber' : 'gray'}>
                    {tpl.back_fields[type].length} of {MAX_BACK}
                  </Badge>
                </p>
                <div className="flex flex-wrap gap-2">
                  {fields.map((f) => {
                    const on = tpl.back_fields[type].includes(f.key);
                    const full = !on && tpl.back_fields[type].length >= MAX_BACK;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        disabled={full}
                        onClick={() => toggleField('back_fields', f.key)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          on
                            ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                            : 'border-ink-200 text-ink-600 hover:border-ink-300 disabled:opacity-40 dark:border-white/10 dark:text-ink-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
                <Field label="Wording on the back" className="mt-4" hint="Terms, or whatever your college prints on a card.">
                  <Textarea rows={3} value={tpl.back_note || ''} onChange={(e) => setTpl({ ...tpl, back_note: e.target.value })} />
                </Field>
              </div>
            )}

            <p className="text-xs text-ink-500">
              A line with nothing in the record is left off the card rather than printed empty. This design applies to
              every {type === 'staff' ? 'staff' : 'student'} card.
            </p>
          </div>

          {/* Live preview */}
          <div className="lg:sticky lg:top-2">
            <p className="mb-3 text-xs uppercase tracking-wider text-ink-400">Preview · sample details</p>
            <div className="space-y-4">
              <IdCardArt card={previewCard} template={tpl} branding={branding} width={340} side="front" />
              {tpl.two_sided && <IdCardArt card={previewCard} template={tpl} branding={branding} width={340} side="back" />}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
