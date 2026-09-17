import { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import {
  PageHeader, Card, Field, Input, Spinner, Badge, useToast,
} from '../components/ui';
import { initials } from '../lib/format';
import { PushToggle } from './Integrations';
import MyIdCard from '../components/MyIdCard';

export default function Account() {
  const { user, refreshUser, roles } = useAuth();
  const toast = useToast();
  const fileRef = useRef(null);

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);

  const changePassword = async (e) => {
    e.preventDefault();
    setError(null);

    if (next !== confirm) { setError('The two new passwords do not match'); return; }
    if (next.length < 8) { setError('Choose a password of at least 8 characters'); return; }

    setBusy(true);
    try {
      const result = await api.post('/auth/change-password', { currentPassword: current, newPassword: next });
      toast.success(result.message || 'Password updated');
      setCurrent(''); setNext(''); setConfirm('');
      await refreshUser();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadAvatar = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api.upload(`/people/users/${user.id}/avatar`, fd);
      toast.success('Picture updated');
      await refreshUser();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  if (!user) return null;

  return (
    <>
      <PageHeader title="My account" subtitle="Your profile and sign-in details." />

      <MyIdCard />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Profile">
          <div className="flex items-center gap-4">
            <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-600 text-lg font-semibold text-white">
              {user.avatar
                ? <img src={api.fileUrl(user.avatar)} alt="" className="h-full w-full object-cover" />
                : initials(user.fullName)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-medium text-ink-900 dark:text-white">{user.fullName}</p>
              <p className="truncate text-sm text-ink-500">{user.email}</p>
              <button
                type="button"
                className="btn-secondary btn-sm mt-2"
                onClick={() => fileRef.current && fileRef.current.click()}
                disabled={uploading}
              >
                {uploading && <Spinner className="h-3.5 w-3.5" />}
                Change picture
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => uploadAvatar(e.target.files && e.target.files[0])}
              />
            </div>
          </div>

          <dl className="mt-5 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-500">Username</dt>
              <dd className="font-mono text-xs">{user.username}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-500">Roles</dt>
              <dd className="flex flex-wrap justify-end gap-1">
                {roles.map((r) => <Badge key={r} tone="blue">{r.replace(/_/g, ' ')}</Badge>)}
              </dd>
            </div>
            {user.student && (
              <>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Admission no.</dt>
                  <dd className="font-mono text-xs">{user.student.admission_no}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Programme</dt>
                  <dd className="text-right">{user.student.program_name || '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Batch / section</dt>
                  <dd className="text-right">
                    {user.student.batch_name || '—'}
                    {user.student.section_name && ` · ${user.student.section_name}`}
                  </dd>
                </div>
              </>
            )}
            {user.staff && (
              <>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Employee ID</dt>
                  <dd className="font-mono text-xs">{user.staff.employee_id}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Designation</dt>
                  <dd className="text-right">{user.staff.designation || '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">Department</dt>
                  <dd className="text-right">{user.staff.department_name || '—'}</dd>
                </div>
              </>
            )}
          </dl>
        </Card>

        <Card title="Notifications" className="lg:col-span-3">
          <p className="mb-3 text-sm text-ink-500">Get notices, grades, fee reminders and messages as notifications on this device, even when the portal is closed.</p>
          <PushToggle />
        </Card>

        <Card title="Change password" className="lg:col-span-2">
          {user.mustChangePassword && (
            <div className="mb-4 rounded-lg border border-amber-400/50 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
              You are signed in with a temporary password. Please set your own now.
            </div>
          )}

          <form onSubmit={changePassword} className="max-w-md space-y-4">
            {error && (
              <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
                {error}
              </div>
            )}
            <Field label="Current password" required>
              <Input
                type="password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="New password" required hint="At least 8 characters.">
              <Input
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Repeat new password" required>
              <Input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>

            <p className="text-xs text-ink-500">
              Changing your password signs you out of every other device.
            </p>

            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Update password
            </button>
          </form>
        </Card>
      </div>
    </>
  );
}
