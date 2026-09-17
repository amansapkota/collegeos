import { useEffect, useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import IdCardArt from '../components/IdCardArt';
import IdCardDesigner from '../components/IdCardDesigner';
import {
  PageHeader, Card, Stat, Table, Badge, Modal, Field, Input, Select, Pagination,
  SearchInput, Loading, ErrorState, EmptyState, Spinner, useToast, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtDateTime, initials } from '../lib/format';

import {
  IdCard, Printer, RefreshCw, Nfc, ScanLine, CircleCheck, TriangleAlert, Users, UserCog,
  Palette, PencilLine, Spline,
} from 'lucide-react';

// Editing what is printed on one person's card. These write to the student or
// staff record, so correcting a blood group here corrects it everywhere -
// there is no card-only copy of the truth to go stale.
function EditDetails({ card, onClose, onSaved }) {
  const toast = useToast();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!card) return;
    const next = {};
    for (const f of card.editable || []) next[f.key] = f.raw ?? '';
    setValues(next);
  }, [card]);

  if (!card) return null;

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put(`/cards/${card.id}/details`, values);
      toast.success('Details updated');
      onSaved(res.card);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Edit card details · ${card.full_name}`}
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Save details
          </button>
        </>
      )}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(card.editable || []).map((f) => (
          <Field key={f.key} label={f.label} className={f.key === 'address' ? 'sm:col-span-2' : ''}>
            <Input
              type={f.type === 'date' ? 'date' : 'text'}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      <p className="mt-4 text-xs text-ink-500">
        These are the {card.holder_type === 'staff' ? 'staff' : 'student'} record&apos;s own fields. Anything left empty is
        simply left off the card. The photo is changed from the person&apos;s profile.
      </p>
    </Modal>
  );
}

const CARD_TONE = { active: 'green', lost: 'amber', revoked: 'red', replaced: 'gray' };

// Issuing, printing and revoking student ID cards. The card is what a student
// taps to be marked present, so "who has one" is operational information, not
// an afterthought.
export default function IdCards() {
  const toast = useToast();
  const { branding } = useAuth();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [who, setWho] = useState('student');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [nfcFor, setNfcFor] = useState(null);
  const [nfcValue, setNfcValue] = useState('');
  const [designing, setDesigning] = useState(false);
  const [editing, setEditing] = useState(null);

  const staffMode = who === 'staff';
  const list = useFetch(staffMode ? '/cards/staff' : '/cards', {
    page,
    q: q || undefined,
    state: state || undefined,
    section_id: staffMode ? undefined : (sectionId || undefined),
  }, [who, page, q, state, sectionId]);
  const sections = useFetch('/academics/sections', { limit: 200 });

  const rows = (list.data && list.data.data) || [];
  const summary = (list.data && list.data.summary) || { students: 0, issued: 0 };
  const pending = summary.students - summary.issued;

  const idOf = (r) => (staffMode ? r.staff_id : r.student_id);
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allShown = rows.length > 0 && rows.every((r) => selected.includes(idOf(r)));

  const issue = async (studentIds) => {
    if (!studentIds.length) return;
    setBusy(true);
    try {
      const res = await api.post('/cards/issue', { holder_type: who, holder_ids: studentIds });
      toast.success(`${res.issued} card(s) issued`);
      if (res.failed.length) toast.error(`${res.failed.length} could not be issued`);
      setSelected([]);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (cardId, status) => {
    try {
      await api.patch(`/cards/${cardId}`, { status });
      toast.success(status === 'active' ? 'Card reactivated' : `Card marked ${status}`);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openPreview = async (cardId) => {
    try {
      setPreview({ loading: true });
      setPreview(await api.get(`/cards/${cardId}/preview`));
    } catch (err) {
      setPreview(null);
      toast.error(err.message);
    }
  };

  const saveNfc = async () => {
    try {
      await api.patch(`/cards/${nfcFor.card_id}`, { nfc_uid: nfcValue.trim() || '' });
      toast.success(nfcValue.trim() ? 'NFC card linked' : 'NFC link removed');
      setNfcFor(null);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const printUrl = selected.length
    ? `/api/files/doc/idcards.pdf?ids=${rows.filter((r) => selected.includes(idOf(r)) && r.card_id).map((r) => r.card_id).join(',')}`
    : null;

  return (
    <>
      <PageHeader
        title={staffMode ? 'Staff ID cards' : 'Student ID cards'}
        icon={IdCard}
        subtitle="Issue, print and revoke the cards people tap to check in"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {selected.length > 0 && (
              <>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setSelected([])}>
                  Clear ({selected.length})
                </button>
                <a
                  className={`btn-secondary btn-sm ${printUrl ? '' : 'pointer-events-none opacity-50'}`}
                  href={printUrl || '#'}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Printer /> Print sheet
                </a>
              </>
            )}
            <button type="button" className="btn-secondary btn-sm" onClick={() => setDesigning(true)}>
              <Palette /> Card design
            </button>
            <button type="button" className="btn-primary btn-sm" disabled={busy || !selected.length} onClick={() => issue(selected)}>
              {busy ? <Spinner className="h-4 w-4" /> : <IdCard />}
              Issue {selected.length ? `(${selected.length})` : ''}
            </button>
          </div>
        )}
      />

      <div className="mb-5 inline-flex rounded-xl border border-ink-200 bg-white p-1 dark:border-white/10 dark:bg-ink-900">
        {[['student', 'Students', Users], ['staff', 'Staff', UserCog]].map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => { setWho(value); setPage(1); setSelected([]); }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              who === value
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      <div className="stagger mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={staffMode ? 'Staff on the roll' : 'Active students'} value={summary.students} icon={Users} />
        <Stat label="Cards issued" value={summary.issued} tone="good" icon={CircleCheck} />
        <Stat label="Still to issue" value={pending} tone={pending > 0 ? 'warn' : 'good'} icon={TriangleAlert} />
      </div>

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-4 dark:border-white/[0.06]">
          <SearchInput
            value={q}
            onChange={(v) => { setQ(v); setPage(1); }}
            placeholder={staffMode ? 'Name, employee no. or card serial…' : 'Name, admission no. or card serial…'}
            className="min-w-[240px] flex-1"
          />
          <Select
            aria-label="Card state"
            value={state}
            onChange={(e) => { setState(e.target.value); setPage(1); }}
            options={[
              { value: '', label: 'Everyone' },
              { value: 'issued', label: 'Has a card' },
              { value: 'missing', label: 'No card yet' },
            ]}
          />
          {!staffMode && (
          <Select
            aria-label="Section"
            value={sectionId}
            onChange={(e) => { setSectionId(e.target.value); setPage(1); }}
            placeholder="All sections"
            options={((sections.data && sections.data.data) || []).map((s) => ({ value: s.id, label: s.name }))}
          />
          )}
        </div>

        {list.loading && <div className="p-4"><Loading rows={6} /></div>}
        {list.error && <div className="p-4"><ErrorState error={list.error} onRetry={list.refetch} /></div>}

        {list.data && !list.loading && (
          <>
            <Table
              keyField={staffMode ? 'staff_id' : 'student_id'}
              rows={rows}
              empty={<EmptyState icon={IdCard} title="Nobody matches" message="Try a different filter." />}
              columns={[
                {
                  key: 'pick',
                  header: (
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      className="h-4 w-4 rounded border-ink-300"
                      checked={allShown}
                      onChange={() => setSelected(allShown
                        ? selected.filter((id) => !rows.some((r) => idOf(r) === id))
                        : [...new Set([...selected, ...rows.map(idOf)])])}
                    />
                  ),
                  className: 'w-10',
                  render: (r) => (
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.full_name}`}
                      className="h-4 w-4 rounded border-ink-300"
                      checked={selected.includes(idOf(r))}
                      onChange={() => toggle(idOf(r))}
                    />
                  ),
                },
                {
                  key: 'full_name',
                  header: staffMode ? 'Staff member' : 'Student',
                  render: (r) => (
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                        {initials(r.full_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink-900 dark:text-white">{r.full_name}</p>
                        <p className="truncate text-xs text-ink-500">
                          {staffMode
                            ? [r.employee_id, r.designation, r.department_name].filter(Boolean).join(' · ')
                            : [r.admission_no, r.program_name, r.section_name].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'serial',
                  header: 'Card',
                  render: (r) => (r.card_id ? (
                    <div>
                      <button type="button" className="link font-mono text-xs" onClick={() => openPreview(r.card_id)}>{r.serial}</button>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-500">
                        <Badge tone={CARD_TONE[r.card_status] || 'gray'} dot>{r.card_status}</Badge>
                        {r.issue_no > 1 && <span>reissue #{r.issue_no}</span>}
                        {r.nfc_uid && <span className="inline-flex items-center gap-1"><Nfc className="h-3 w-3" /> linked</span>}
                      </p>
                    </div>
                  ) : <span className="text-xs text-ink-400">Not issued</span>),
                },
                {
                  key: 'last_used_at',
                  header: 'Last tap',
                  render: (r) => (r.last_used_at
                    ? <span className="whitespace-nowrap text-xs text-ink-500">{fmtDateTime(r.last_used_at)}</span>
                    : <span className="text-xs text-ink-400">—</span>),
                },
                {
                  key: 'actions',
                  header: '',
                  render: (r) => (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {r.card_id && (
                        <a className="btn-secondary btn-sm" href={`/api/files/doc/idcard/${r.card_id}.pdf`} target="_blank" rel="noreferrer" title="Print this card">
                          <Printer />
                        </a>
                      )}
                      {r.card_id && (
                        <button type="button" className="btn-secondary btn-sm" title="View and edit this card" onClick={() => openPreview(r.card_id)}>
                          <Spline />
                        </button>
                      )}
                      {r.card_id && (
                        <button type="button" className="btn-secondary btn-sm" title="Link an NFC card" onClick={() => { setNfcFor(r); setNfcValue(r.nfc_uid || ''); }}>
                          <Nfc />
                        </button>
                      )}
                      {r.card_id && r.card_status === 'active' && (
                        <ConfirmButton
                          className="btn-secondary btn-sm"
                          message={`Mark ${r.full_name}'s card lost? It stops working immediately.`}
                          onConfirm={() => setStatus(r.card_id, 'lost')}
                        >
                          Lost
                        </ConfirmButton>
                      )}
                      <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => issue([idOf(r)])}>
                        {r.card_id ? <><RefreshCw /> Reissue</> : 'Issue'}
                      </button>
                    </div>
                  ),
                },
              ]}
            />
            <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Card>

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        size="xl"
        title={preview && !preview.loading ? `Card · ${preview.full_name}` : 'Card'}
        footer={preview && !preview.loading ? (
          <>
            <button type="button" className="btn-secondary" onClick={() => { setEditing(preview); }}>
              <PencilLine /> Edit details
            </button>
            <a className="btn-primary" href={`/api/files/doc/idcard/${preview.id}.pdf`} target="_blank" rel="noreferrer">
              <Printer /> Print this card
            </a>
          </>
        ) : null}
      >
        {preview && preview.loading && <Loading rows={3} />}
        {preview && !preview.loading && (
          <div>
            <IdCardArt card={preview} template={preview.template} branding={branding} width={360} />

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-ink-50 px-3.5 py-3 dark:bg-white/[0.04]">
                <p className="text-[11px] uppercase tracking-wider text-ink-400">Serial</p>
                <p className="mt-0.5 font-mono text-sm">{preview.serial}</p>
              </div>
              <div className="rounded-xl bg-ink-50 px-3.5 py-3 dark:bg-white/[0.04]">
                <p className="text-[11px] uppercase tracking-wider text-ink-400">Status</p>
                <p className="mt-1"><Badge tone={CARD_TONE[preview.status] || 'gray'} dot>{preview.status}</Badge></p>
              </div>
              <div className="rounded-xl bg-ink-50 px-3.5 py-3 dark:bg-white/[0.04]">
                <p className="text-[11px] uppercase tracking-wider text-ink-400">Sides</p>
                <p className="mt-0.5 text-sm">{preview.template && preview.template.two_sided ? 'Front and back' : 'Front only'}</p>
              </div>
            </div>

            <p className="mt-4 flex items-start gap-2 rounded-xl bg-ink-50 px-3 py-2 text-[11px] leading-relaxed text-ink-500 dark:bg-white/[0.04]">
              <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              The code marks attendance only through a registered device or a teacher&apos;s scan, and only for a class
              timetabled at that moment.
            </p>
          </div>
        )}
      </Modal>

      <IdCardDesigner
        open={designing}
        holderType={who}
        onClose={() => setDesigning(false)}
        onSaved={() => { if (preview && preview.id) openPreview(preview.id); }}
      />

      <EditDetails
        card={editing}
        onClose={() => setEditing(null)}
        onSaved={(card) => {
          setEditing(null);
          setPreview((p) => (p && p.id === card.id ? { ...card, template: p.template } : p));
          list.refetch();
        }}
      />

      <Modal
        open={!!nfcFor}
        onClose={() => setNfcFor(null)}
        title="Link an NFC or RFID card"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setNfcFor(null)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveNfc}>Save</button>
          </>
        )}
      >
        <Field label="Card serial" hint="Tap the card on a reader and paste the serial it reports. Leave empty to unlink.">
          <Input value={nfcValue} onChange={(e) => setNfcValue(e.target.value)} placeholder="04A2B3C4D5E6F7" autoFocus />
        </Field>
        <p className="mt-3 text-xs text-ink-500">
          Students with a plastic NFC card can tap that instead of showing the printed QR. Both work for the same card record.
        </p>
      </Modal>
    </>
  );
}
