import { useState } from 'react';
import {
  Routes, Route, Navigate, useLocation, useSearchParams, Link, useNavigate,
} from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { Spinner, Card, EmptyState, Field, Input, useToast } from './components/ui';
import api from './lib/api';
import { Lock, Compass } from 'lucide-react';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Account from './pages/Account';
import {
  Departments, Programs, Courses, Batches, Terms, Rooms, Campuses,
} from './pages/Academics';
import { StudentList, StudentDetail } from './pages/Students';
import { StaffList, StaffDetail } from './pages/Staff';
import { ClassList, ClassDetail } from './pages/Classes';
import Attendance from './pages/Attendance';
import { Materials, Assignments, AssignmentDetail } from './pages/LMS';
import {
  ExamList, ExamDetail, Marks, Results,
} from './pages/Exams';
import {
  QuestionBank, QuizList, QuizDetail, QuizAttempt, QuizReview,
} from './pages/Quizzes';
import {
  Invoices, InvoiceDetail, Payments, FeeStructures, Expenses, Scholarships,
} from './pages/Finance';
import { Leave, Payroll, MyPayslips } from './pages/HR';
import { LibraryCatalogue, MyBooks } from './pages/Library';
import {
  Notices, NoticeDetail, Messages, Calendar, Timetable, Complaints, Documents,
  Internships, Guardians,
} from './pages/Comms';
import {
  Users, Roles, Settings, Audit, Reports,
} from './pages/Admin';
import AttendanceAlerts from './pages/AttendanceAlerts';
import Integrations from './pages/Integrations';
import DemoRequests from './pages/DemoRequests';
import IdCards from './pages/IdCards';
import CheckinDevices from './pages/CheckinDevices';
import LiveBoard from './pages/LiveBoard';
import DailyAttendance from './pages/DailyAttendance';
import Kiosk from './pages/Kiosk';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="grid h-full place-items-center text-ink-500"><Spinner className="h-7 w-7" /></div>;
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

// Screens are guarded here as well as on the server. The server is the real
// boundary; this only saves a person from landing on a page that would 403.
function Guard({ perm, role, children }) {
  const { can, hasRole } = useAuth();
  if ((perm && !can(...perm)) || (role && !hasRole(...role))) {
    return (
      <Card>
        <EmptyState
          icon={Lock}
          title="This area is not available for your account"
          message="If you need access, ask the college administration to update your role."
          action={<Link to="/dashboard" className="btn-primary">Back to dashboard</Link>}
        />
      </Card>
    );
  }
  return children;
}

function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) { setError('The passwords do not match'); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post('/auth/reset-password', { token: params.get('token'), password });
      toast.success(res.message);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-full place-items-center px-5 py-10">
      <form onSubmit={submit} className="card card-pad w-full max-w-sm space-y-4">
        <h1 className="text-lg font-semibold">Choose a new password</h1>
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}
        <Field label="New password" hint="At least 8 characters.">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        </Field>
        <Field label="Repeat password">
          <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={busy || !params.get('token')}>
          {busy && <Spinner className="h-4 w-4" />} Set password
        </button>
        <Link to="/login" className="block text-center text-xs text-ink-500 hover:underline">Back to sign in</Link>
      </form>
    </div>
  );
}

function NotFound() {
  return (
    <Card>
      <EmptyState
        icon={Compass}
        title="Page not found"
        message="That address does not match any screen."
        action={<Link to="/dashboard" className="btn-primary">Go to dashboard</Link>}
      />
    </Card>
  );
}

export default function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* A door check-in point: no user signs in here, the device carries its
          own token, so this route sits outside the authenticated layout. */}
      <Route path="/kiosk" element={<Kiosk />} />

      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        {/* "/" itself is the public landing page served by the server; inside the app it just forwards. */}
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="account" element={<Account />} />
        <Route path="timetable" element={<Guard perm={['timetable.view']}><Timetable /></Guard>} />
        <Route path="calendar" element={<Guard perm={['calendar.view']}><Calendar /></Guard>} />
        <Route path="notices" element={<Guard perm={['notices.view']}><Notices /></Guard>} />
        <Route path="notices/:id" element={<Guard perm={['notices.view']}><NoticeDetail /></Guard>} />
        <Route path="messages" element={<Guard perm={['messages.view']}><Messages /></Guard>} />
        <Route path="messages/:threadId" element={<Guard perm={['messages.view']}><Messages /></Guard>} />

        <Route path="classes" element={<Guard perm={['offerings.view']}><ClassList /></Guard>} />
        <Route path="classes/:id" element={<Guard perm={['offerings.view']}><ClassDetail /></Guard>} />
        <Route path="materials" element={<Guard perm={['materials.view']}><Materials /></Guard>} />
        <Route path="assignments" element={<Guard perm={['assignments.view']}><Assignments /></Guard>} />
        <Route path="assignments/:id" element={<Guard perm={['assignments.view']}><AssignmentDetail /></Guard>} />
        <Route path="quizzes" element={<Guard perm={['quizzes.view', 'quizzes.attempt']}><QuizList /></Guard>} />
        <Route path="quizzes/:id" element={<Guard perm={['quizzes.view', 'quizzes.attempt']}><QuizDetail /></Guard>} />
        <Route path="quizzes/:id/attempt/:attemptId" element={<Guard perm={['quizzes.attempt']}><QuizAttempt /></Guard>} />
        <Route path="quizzes/:id/attempt/:attemptId/review" element={<Guard perm={['quizzes.view', 'quizzes.attempt']}><QuizReview /></Guard>} />
        <Route path="attendance" element={<Guard perm={['attendance.view']}><Attendance /></Guard>} />
        <Route path="insights/attendance" element={<Guard perm={['attendance.report']}><AttendanceAlerts /></Guard>} />

        <Route path="exams" element={<Guard perm={['exams.view']}><ExamList /></Guard>} />
        <Route path="exams/:id" element={<Guard perm={['exams.view']}><ExamDetail /></Guard>} />
        <Route path="marks" element={<Guard perm={['marks.manage']}><Marks /></Guard>} />
        <Route path="results" element={<Guard perm={['results.view']}><Results /></Guard>} />
        <Route path="question-bank" element={<Guard perm={['questions.view']}><QuestionBank /></Guard>} />

        <Route path="students" element={<Guard perm={['students.view']}><StudentList /></Guard>} />
        <Route path="students/:id" element={<Guard perm={['students.view']}><StudentDetail /></Guard>} />
        <Route path="staff" element={<Guard perm={['staff.view']}><StaffList /></Guard>} />
        <Route path="staff/:id" element={<Guard perm={['staff.view']}><StaffDetail /></Guard>} />
        <Route path="guardians" element={<Guard perm={['guardians.view']}><Guardians /></Guard>} />

        <Route path="academics/departments" element={<Guard perm={['academics.view']}><Departments /></Guard>} />
        <Route path="academics/programs" element={<Guard perm={['academics.view']}><Programs /></Guard>} />
        <Route path="academics/courses" element={<Guard perm={['academics.view']}><Courses /></Guard>} />
        <Route path="academics/batches" element={<Guard perm={['academics.view']}><Batches /></Guard>} />
        <Route path="academics/terms" element={<Guard perm={['academics.view']}><Terms /></Guard>} />
        <Route path="academics/rooms" element={<Guard perm={['academics.view']}><Rooms /></Guard>} />
        <Route path="academics/campuses" element={<Guard perm={['academics.view']}><Campuses /></Guard>} />

        <Route path="finance/invoices" element={<Guard perm={['invoices.view']}><Invoices /></Guard>} />
        <Route path="finance/invoices/:id" element={<Guard perm={['invoices.view']}><InvoiceDetail /></Guard>} />
        <Route path="finance/payments" element={<Guard perm={['payments.view']}><Payments /></Guard>} />
        <Route path="finance/fees" element={<Guard perm={['fees.view']}><FeeStructures /></Guard>} />
        <Route path="finance/expenses" element={<Guard perm={['expenses.view']}><Expenses /></Guard>} />
        <Route path="finance/scholarships" element={<Guard perm={['fees.view']}><Scholarships /></Guard>} />

        <Route path="hr/leave" element={<Guard perm={['leave.view', 'leave.apply']}><Leave /></Guard>} />
        <Route path="hr/payroll" element={<Guard perm={['payroll.view']}><Payroll /></Guard>} />
        <Route path="hr/payslips" element={<MyPayslips />} />

        <Route path="library" element={<Guard perm={['library.view']}><LibraryCatalogue /></Guard>} />
        <Route path="library/my-books" element={<Guard perm={['library.view']}><MyBooks /></Guard>} />
        <Route path="documents" element={<Guard perm={['documents.view']}><Documents /></Guard>} />
        <Route path="internships" element={<Guard perm={['internships.view']}><Internships /></Guard>} />
        <Route path="complaints" element={<Guard perm={['complaints.view', 'complaints.submit']}><Complaints /></Guard>} />

        <Route path="reports" element={<Guard perm={['reports.view']}><Reports /></Guard>} />
        <Route path="users" element={<Guard perm={['users.view']}><Users /></Guard>} />
        <Route path="roles" element={<Guard perm={['roles.view']}><Roles /></Guard>} />
        <Route path="settings" element={<Guard perm={['settings.view']}><Settings /></Guard>} />
        <Route path="settings/integrations" element={<Guard perm={['settings.view']}><Integrations /></Guard>} />
        <Route path="settings/demo-requests" element={<Guard role={['super_admin']}><DemoRequests /></Guard>} />
        <Route path="id-cards" element={<Guard perm={['idcards.view']}><IdCards /></Guard>} />
        <Route path="settings/check-in" element={<Guard perm={['devices.view']}><CheckinDevices /></Guard>} />
        <Route path="attendance/live" element={<Guard perm={['attendance.report']}><LiveBoard /></Guard>} />
        <Route path="attendance/daily" element={<Guard perm={['attendance.view']}><DailyAttendance /></Guard>} />
        <Route path="audit" element={<Guard perm={['audit.view']}><Audit /></Guard>} />

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
