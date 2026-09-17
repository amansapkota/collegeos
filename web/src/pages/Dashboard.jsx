import { Link } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  PieChart, Pie, Cell, Legend,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useFetch } from '../lib/hooks';
import { useWard } from '../context/WardContext';
import { StudentInsightCard } from '../components/AIWidgets';
import {
  Card, Stat, Loading, ErrorState, EmptyState, StatusBadge, Badge,
} from '../components/ui';
import {
  fmtMoney, fmtPercent, fmtTime, fmtDate, fmtRelative, fmtNumber, percentTone,
} from '../lib/format';

import {
  BarChart3, BookOpen, CalendarClock, CalendarDays, HeartHandshake, MessagesSquare, PenLine, UserPlus,
  Award, BookMarked, Building2, CircleCheck, ClipboardCheck, CloudSun, CreditCard, GraduationCap, Library, Megaphone, MessageSquareWarning, NotebookPen, Palmtree, Pin, Receipt, Target, TrendingDown, TrendingUp, UserCog, Users,
} from 'lucide-react';

// One palette for every chart on the dashboard, so a colour means the same
// thing wherever it appears.
const SERIES = ['#0B58E0', '#35B5DC', '#7c3aed', '#10b981', '#f59e0b', '#ef4444'];

const chartAxis = {
  stroke: 'currentColor',
  fontSize: 11,
  tickLine: false,
  axisLine: false,
};

function ChartTooltip({ active, payload, label, formatter }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs shadow-pop dark:border-ink-700 dark:bg-ink-850">
      <p className="mb-1 font-medium text-ink-800 dark:text-ink-100">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="text-ink-600 dark:text-ink-300">
          {p.name}: <span className="font-semibold">{formatter ? formatter(p.value) : p.value}</span>
        </p>
      ))}
    </div>
  );
}

function TodayClasses({ classes, dayName, emptyHint }) {
  return (
    <Card title={`Today — ${dayName || ''}`} bodyClass="">
      {!classes || classes.length === 0 ? (
        <EmptyState icon={CloudSun} title="No classes scheduled today" message={emptyHint} />
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
          {classes.map((c, i) => (
            <li key={`${c.code}-${c.start_time}-${i}`} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <div className="w-20 shrink-0 text-xs tabular-nums text-ink-500">
                <div className="font-medium text-ink-700 dark:text-ink-200">{fmtTime(c.start_time)}</div>
                <div>{fmtTime(c.end_time)}</div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink-900 dark:text-white">{c.title}</p>
                <p className="truncate text-xs text-ink-500">
                  {c.code}
                  {c.section_name && ` · Section ${c.section_name}`}
                  {c.faculty_name && ` · ${c.faculty_name}`}
                  {c.room_name && ` · ${c.room_name}`}
                </p>
              </div>
              {c.kind && c.kind !== 'lecture' && <Badge tone="cyan">{c.kind}</Badge>}
              {c.offering_id && (
                <Link to={`/classes/${c.offering_id}`} className="btn-secondary btn-sm">Open</Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NoticeList({ notices }) {
  return (
    <Card
      title="Notices"
      actions={<Link to="/notices" className="text-xs link">See all</Link>}
      bodyClass=""
    >
      {!notices || notices.length === 0 ? (
        <EmptyState icon={Megaphone} title="No notices" message="Announcements will show up here." />
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
          {notices.map((n) => (
            <li key={n.id}>
              <Link to={`/notices/${n.id}`} className="block px-4 py-3 row-hover sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink-900 dark:text-white">
                    {n.is_pinned ? <Pin className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-brand-500" aria-label="Pinned" /> : null}{n.title}
                  </p>
                  {n.priority !== 'normal' && (
                    <Badge tone={n.priority === 'urgent' ? 'red' : 'amber'}>{n.priority}</Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-500">{fmtRelative(n.published_at)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function StudentDashboard({ data }) {
  const s = data.stats || {};
  return (
    <>
      <div className="stagger mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Courses" value={s.courses} hint={data.term ? data.term.name : null} icon={GraduationCap} />
        <Stat
          label="Attendance"
          value={fmtPercent(s.attendancePercent)}
          tone={percentTone(s.attendancePercent)}
          hint="75% required"
          icon={ClipboardCheck}
        />
        <Stat label="GPA" value={s.gpa ?? '—'} hint={s.cgpa ? `CGPA ${s.cgpa}` : 'Not published'} tone="brand" icon={Award} />
        <Stat
          label="Fees due"
          value={fmtMoney(s.outstandingFees)}
          tone={Number(s.outstandingFees) > 0 ? 'bad' : 'good'}
          hint={Number(s.outstandingFees) > 0 ? 'Payment pending' : 'All clear'}
          icon={Receipt}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <TodayClasses
            classes={data.todayClasses}
            dayName={data.todayName}
            emptyHint="Enjoy the break, or check your full timetable."
          />

          <Card
            title="Upcoming assignments"
            actions={<Link to="/assignments" className="text-xs link">See all</Link>}
            bodyClass=""
          >
            {!data.upcomingAssignments || data.upcomingAssignments.length === 0 ? (
              <EmptyState icon={CircleCheck} title="Nothing due" message="You are up to date." />
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                {data.upcomingAssignments.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <Link to={`/assignments/${a.id}`} className="truncate text-sm font-medium text-ink-900 hover:underline dark:text-white">
                        {a.title}
                      </Link>
                      <p className="truncate text-xs text-ink-500">
                        {a.course_code} · due {fmtRelative(a.due_at)} ({fmtDate(a.due_at)})
                      </p>
                    </div>
                    {a.submission_status
                      ? <StatusBadge status={a.submission_status} />
                      : <Badge tone="amber">not submitted</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {data.portal === 'student' && <StudentInsightCard audience="self" title="My progress insight" />}
          <NoticeList notices={data.notices} />
          <Card title="Fee summary">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-ink-500">Billed</dt><dd className="tabular-nums">{fmtMoney(data.fees && data.fees.billed)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Paid</dt><dd className="tabular-nums text-emerald-600 dark:text-emerald-400">{fmtMoney(data.fees && data.fees.paid)}</dd></div>
              <div className="flex justify-between border-t border-ink-200 pt-2 font-medium dark:border-ink-800">
                <dt>Outstanding</dt>
                <dd className="tabular-nums">{fmtMoney(data.fees && data.fees.outstanding)}</dd>
              </div>
            </dl>
            <Link to="/finance/invoices" className="btn-secondary btn-sm mt-3 w-full">View invoices</Link>
          </Card>
        </div>
      </div>
    </>
  );
}

function FacultyDashboard({ data }) {
  const s = data.stats || {};
  return (
    <>
      <div className="stagger mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="My classes" value={s.classes} hint={data.term ? data.term.name : null} icon={GraduationCap} />
        <Stat label="Students taught" value={fmtNumber(s.students)} icon={Users} />
        <Stat
          label="Awaiting grading"
          value={s.pendingGrading}
          tone={s.pendingGrading > 0 ? 'warn' : 'good'}
          hint="Assignment submissions"
          icon={NotebookPen}
        />
        <Stat label="My pending leave" value={s.pendingLeave} icon={Palmtree} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <TodayClasses classes={data.todayClasses} dayName={data.todayName} emptyHint="No teaching scheduled today." />

          <Card title="My classes" bodyClass="">
            {!data.myClasses || data.myClasses.length === 0 ? (
              <EmptyState icon={GraduationCap} title="No classes assigned" message="Ask the administration to assign you to a class." />
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                {data.myClasses.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <Link to={`/classes/${c.id}`} className="truncate text-sm font-medium text-ink-900 hover:underline dark:text-white">
                        {c.title}
                      </Link>
                      <p className="text-xs text-ink-500">
                        {c.code}{c.section_name && ` · Section ${c.section_name}`} · {c.student_count} students
                      </p>
                    </div>
                    <Link to={`/attendance?offering_id=${c.id}`} className="btn-secondary btn-sm">Attendance</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <NoticeList notices={data.notices} />
      </div>
    </>
  );
}

function AdminDashboard({ data }) {
  const s = data.stats || {};
  const f = data.finance || {};
  const p = data.pending || {};
  const charts = data.charts || {};

  const admissions = (charts.admissions || []).map((r) => ({ month: r.month, students: Number(r.n) }));
  const byProgram = (charts.byProgram || []).map((r) => ({ name: r.code || r.name, students: Number(r.n) }));
  const gender = (charts.genderSplit || []).map((r) => ({ name: r.gender, value: Number(r.n) }));

  return (
    <>
      <div className="stagger mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
        <Stat label="Students" value={fmtNumber(s.students)} icon={Users} />
        <Stat label="Staff" value={fmtNumber(s.staff)} icon={UserCog} />
        <Stat label="Programmes" value={s.programs} icon={Target} />
        <Stat label="Courses" value={s.courses} icon={BookMarked} />
        <Stat label="Departments" value={s.departments} icon={Building2} />
        <Stat label="Library titles" value={fmtNumber(s.books)} icon={Library} />
      </div>

      <div className="stagger mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Collected this month" value={fmtMoney(f.this_month)} tone="good" icon={CreditCard} />
        <Stat label="Outstanding fees" value={fmtMoney(f.outstanding)} tone={Number(f.outstanding) > 0 ? 'warn' : 'good'} icon={Receipt} />
        <Stat label="Expenses this month" value={fmtMoney(f.expenses_this_month)} icon={TrendingDown} />
        <Stat
          label="Attendance today"
          value={fmtPercent(data.attendanceToday && data.attendanceToday.percent)}
          tone={percentTone(data.attendanceToday && data.attendanceToday.percent)}
          hint={`${(data.attendanceToday && data.attendanceToday.sessions) || 0} registers taken`}
          icon={ClipboardCheck}
        />
      </div>

      {(p.leave_requests > 0 || p.complaints > 0 || p.overdue_books > 0 || p.overdue_invoices > 0) && (
        <div className="mb-5 flex flex-wrap gap-2">
          {p.leave_requests > 0 && <Link to="/hr/leave" className="btn-secondary btn-sm"><Palmtree /> {p.leave_requests} leave request(s)</Link>}
          {p.complaints > 0 && <Link to="/complaints" className="btn-secondary btn-sm"><MessageSquareWarning /> {p.complaints} open complaint(s)</Link>}
          {p.overdue_books > 0 && <Link to="/library" className="btn-secondary btn-sm"><Library /> {p.overdue_books} overdue book(s)</Link>}
          {p.overdue_invoices > 0 && <Link to="/finance/invoices?status=overdue" className="btn-secondary btn-sm"><Receipt /> {p.overdue_invoices} overdue invoice(s)</Link>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Admissions, last 12 months" className="lg:col-span-2">
          {admissions.length === 0 ? (
            <EmptyState icon={TrendingUp} title="No admission history yet" message="Admit students and the trend will build here." />
          ) : (
            <div className="h-64 text-ink-500">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={admissions} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} vertical={false} />
                  <XAxis dataKey="month" {...chartAxis} />
                  <YAxis allowDecimals={false} {...chartAxis} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', opacity: 0.06 }} />
                  <Bar dataKey="students" name="Admitted" fill={SERIES[0]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Students by gender">
          {gender.length === 0 ? (
            <EmptyState icon={Users} title="No students yet" />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={gender} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={2}>
                    {gender.map((entry, i) => <Cell key={entry.name} fill={SERIES[i % SERIES.length]} />)}
                  </Pie>
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Enrolment by programme" className="lg:col-span-2">
          {byProgram.length === 0 ? (
            <EmptyState icon={Target} title="No programmes yet" />
          ) : (
            <div className="h-64 text-ink-500">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byProgram} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} {...chartAxis} />
                  <YAxis type="category" dataKey="name" width={70} {...chartAxis} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', opacity: 0.06 }} />
                  <Bar dataKey="students" name="Students" fill={SERIES[1]} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <NoticeList notices={data.notices} />
      </div>
    </>
  );
}


const QUICK_ACTIONS = {
  admin: [
    { to: '/students', label: 'Admit a student', perm: 'students.manage', icon: UserPlus },
    { to: '/finance/invoices', label: 'Issue invoices', perm: 'invoices.manage', icon: Receipt },
    { to: '/notices', label: 'Post a notice', perm: 'notices.manage', icon: Megaphone },
    { to: '/reports', label: 'View reports', perm: 'reports.view', icon: BarChart3 },
  ],
  faculty: [
    { to: '/attendance', label: 'Take attendance', perm: 'attendance.view', icon: ClipboardCheck },
    { to: '/assignments', label: 'Set an assignment', perm: 'assignments.view', icon: NotebookPen },
    { to: '/materials', label: 'Share notes', perm: 'materials.view', icon: BookOpen },
    { to: '/marks', label: 'Enter marks', perm: 'marks.manage', icon: PenLine },
  ],
  student: [
    { to: '/timetable', label: 'My timetable', perm: 'timetable.view', icon: CalendarClock },
    { to: '/assignments', label: 'Assignments', perm: 'assignments.view', icon: NotebookPen },
    { to: '/results', label: 'My results', perm: 'results.view', icon: Award },
    { to: '/finance/invoices', label: 'Pay fees', perm: 'invoices.view', icon: CreditCard },
  ],
  guardian: [
    { to: '/attendance', label: 'Attendance', perm: 'attendance.view', icon: ClipboardCheck },
    { to: '/results', label: 'Results', perm: 'results.view', icon: Award },
    { to: '/finance/invoices', label: 'Fees', perm: 'invoices.view', icon: CreditCard },
    { to: '/messages', label: 'Message a teacher', perm: 'messages.view', icon: MessagesSquare },
  ],
};

function WelcomeBanner({ greeting, firstName, term, portal }) {
  const { can } = useAuth();
  const actions = (QUICK_ACTIONS[portal] || []).filter((a) => can(a.perm));
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  return (
    <section
      className="relative mb-6 overflow-hidden rounded-3xl p-6 text-white shadow-[0_20px_50px_-24px_rgba(11,88,224,0.65)] sm:p-8"
      style={{ background: 'linear-gradient(120deg, #0B58E0 0%, #0a3fa3 45%, #06245e 100%)' }}
    >
      <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-cyanstar-400/30 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-brand-400/25 blur-3xl" aria-hidden />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.08]"
        style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.9) 1px, transparent 1px)', backgroundSize: '18px 18px', maskImage: 'linear-gradient(90deg, transparent, black 60%)' }}
        aria-hidden
      />
      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm text-white/70"><CalendarDays className="h-4 w-4" /> {today}</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            {greeting}{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-1.5 text-sm text-white/75">
            {term
              ? `${term.name} · ${fmtDate(term.start_date)} to ${fmtDate(term.end_date)}`
              : 'No academic term is marked as current yet.'}
          </p>
        </div>
        {actions.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {actions.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className="group inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm font-medium text-white backdrop-blur transition hover:border-white/30 hover:bg-white/20"
              >
                <Icon className="h-4 w-4 text-cyanstar-400 transition group-hover:scale-110" />
                {label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { wardQuery, wardId } = useWard();
  const { data, loading, error, refetch } = useFetch('/dashboard', wardQuery, [wardId]);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  const firstName = user && user.fullName ? user.fullName.split(' ')[0] : '';

  return (
    <>
      <WelcomeBanner
        greeting={greeting}
        firstName={firstName}
        term={data && data.term}
        portal={data ? data.portal : null}
      />

      {loading && <Loading rows={6} />}
      {error && <ErrorState error={error} onRetry={refetch} />}

      {data && !loading && (
        <>
          {data.portal === 'student' && <StudentDashboard data={data} />}
          {data.portal === 'guardian' && (
            <>
              {data.ward && (
                <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-sm dark:border-brand-400/20 dark:bg-brand-500/10">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><HeartHandshake className="h-4 w-4" /></span>
                  <span>
                    Viewing <strong className="text-ink-900 dark:text-white">{data.ward.full_name}</strong>
                    <span className="text-ink-500">
                      {data.ward.program_name && ` · ${data.ward.program_name}`}
                      {data.ward.section_name && ` · Section ${data.ward.section_name}`}
                      {data.ward.admission_no && ` · ${data.ward.admission_no}`}
                    </span>
                  </span>
                </div>
              )}
              <StudentDashboard data={data} />
            </>
          )}
          {data.portal === 'faculty' && <FacultyDashboard data={data} />}
          {data.portal === 'admin' && <AdminDashboard data={data} />}
        </>
      )}
    </>
  );
}
