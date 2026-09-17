import { useState } from 'react';
import api from '../lib/api';
import {
  Modal, Badge, Spinner, Checkbox, Table, useToast,
} from './ui';

import {
  FileSpreadsheet,
} from 'lucide-react';

function downloadCsv(rows, filename) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = `﻿${rows.map((r) => r.map(esc).join(',')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Three steps: pick a file -> review every row (nothing written yet) -> import
// the valid rows and download the sign-in details.
export default function ImportStudents({ open, onClose, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);
  const [result, setResult] = useState(null);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const reset = () => { setFile(null); setCheck(null); setResult(null); setError(null); };
  const close = () => { if (result) onDone(); reset(); onClose(); };

  const submit = async (commit) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('commit', commit ? 'true' : 'false');
      fd.append('send_welcome_email', sendEmail ? 'true' : 'false');
      const res = await api.upload('/people/students/import', fd);
      if (commit) {
        setResult(res);
        toast.success(`${res.created} student(s) imported`);
      } else {
        setCheck(res);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const templateLink = (
    <a className="link" href="/api/people/students/import/template" onClick={async (e) => {
      // The template route needs the bearer token, so fetch it rather than
      // relying on a bare link.
      e.preventDefault();
      try {
        const text = await api.get('/people/students/import/template');
        const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'student-import-template.csv'; a.click();
        URL.revokeObjectURL(url);
      } catch (err) { toast.error(err.message); }
    }}
    >
      Download the template
    </a>
  );

  return (
    <Modal
      open={open}
      onClose={close}
      size="xl"
      title="Import students from a spreadsheet"
      footer={result ? (
        <>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => downloadCsv(
              [['Full name', 'Email', 'Admission no.', 'Username', 'Temporary password'],
                ...result.credentials.map((c) => [c.full_name, c.email, c.admission_no, c.username, c.password])],
              `student-logins-${new Date().toISOString().slice(0, 10)}.csv`,
            )}
          >
            Download sign-in details
          </button>
          <button type="button" className="btn-primary" onClick={close}>Done</button>
        </>
      ) : check ? (
        <>
          <button type="button" className="btn-secondary" onClick={() => setCheck(null)}>Choose another file</button>
          <button type="button" className="btn-primary" disabled={busy || !check.valid} onClick={() => submit(true)}>
            {busy && <Spinner className="h-4 w-4" />} Import {check.valid} student{check.valid === 1 ? '' : 's'}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
          <button type="button" className="btn-primary" disabled={!file || busy} onClick={() => submit(false)}>
            {busy && <Spinner className="h-4 w-4" />} Check file
          </button>
        </>
      )}
    >
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </div>
      )}

      {!check && !result && (
        <div className="space-y-4 text-sm">
          <ol className="list-decimal space-y-1.5 pl-5 text-ink-600 dark:text-ink-300">
            <li>{templateLink} and fill one row per student. Save it as CSV (Excel: <em>File → Save As → CSV UTF-8</em>).</li>
            <li>Required: <strong>full_name</strong>, <strong>email</strong>, <strong>admission_no</strong>. Programme, batch and section are matched by their code and name.</li>
            <li>Check the file first — nothing is saved until you confirm.</li>
          </ol>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-ink-300 px-6 py-10 text-center transition hover:border-brand-500 dark:border-ink-700">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><FileSpreadsheet className="h-6 w-6" aria-hidden /></span>
            <span className="font-medium">{file ? file.name : 'Choose a CSV file'}</span>
            <span className="text-xs text-ink-500">Up to 2000 students, 5 MB</span>
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => setFile(e.target.files && e.target.files[0])} />
          </label>
          <Checkbox label="Email each student their sign-in details after importing" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
        </div>
      )}

      {check && !result && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge tone="blue">{check.total} rows</Badge>
            <Badge tone="green">{check.valid} ready to import</Badge>
            {check.invalid > 0 && <Badge tone="red">{check.invalid} with problems (will be skipped)</Badge>}
          </div>
          <div className="-mx-5">
            <Table
              keyField="row"
              columns={[
                { key: 'row', header: 'Row', className: 'w-14 tabular-nums' },
                { key: 'full_name', header: 'Name', render: (r) => <span className="font-medium">{r.full_name || '—'}</span> },
                { key: 'email', header: 'Email', render: (r) => <span className="text-xs">{r.email || '—'}</span> },
                { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no || '—'}</span> },
                {
                  key: 'errors',
                  header: 'Status',
                  render: (r) => (r.errors.length
                    ? <ul className="space-y-0.5 text-xs text-red-600 dark:text-red-400">{r.errors.map((e) => <li key={e}>• {e}</li>)}</ul>
                    : <Badge tone="green">ready</Badge>),
                },
              ]}
              rows={check.rows}
            />
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Badge tone="green">{result.created} imported</Badge>
            {result.skipped > 0 && <Badge tone="amber">{result.skipped} skipped</Badge>}
            {result.failed > 0 && <Badge tone="red">{result.failed} failed</Badge>}
          </div>
          <div className="rounded-lg border border-amber-400/50 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            Download the sign-in details now — temporary passwords are shown only once.
            {sendEmail && ' They are also being emailed to each student.'}
          </div>
          {result.failures.length > 0 && (
            <ul className="text-xs text-red-600 dark:text-red-400">
              {result.failures.map((f) => <li key={f.row}>Row {f.row} ({f.full_name}): {f.error}</li>)}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
