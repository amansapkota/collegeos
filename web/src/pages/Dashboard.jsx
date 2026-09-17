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
  PageHeader, Card, Stat, Loading, ErrorState, EmptyState, StatusBadge, Badge,
} from '../components/ui';
import {
  fmtMoney, fmtPercent, fmtTime, fmtDate, fmtRelative, fmtNumber, percentTone,
} from '../lib/format';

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
        <EmptyState icon="🌤" title="No classes scheduled today" message={emptyHint} />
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
        <EmptyState icon="📢" title="No notices" message="Announcements will show up here." />
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
          {notices.map((n) => (
            <li key={n.id}>
              <Link to={`/notices/${n.id}`} className="block px-4 py-3 row-hover sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink-900 dark:text-white">
                    {n.is_pinned ? '📌 ' : ''}{n.title}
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
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Courses" value={s.courses} hint={data.term ? data.term.name : null} icon="🎓" />
        <Stat
          label="Attendance"
          value={fmtPercent(s.attendancePercent)}
          tone={percentTone(s.attendancePercent)}
          hint="75% required"
          icon="✔"
        />
        <Stat label="GPA" value={s.gpa ?? '—'} hint={s.cgpa ? `CGPA ${s.cgpa}` : 'Not published'} tone="brand" icon="🏅" />
        <Stat
          label="Fees due"
          value={fmtMoney(s.outstandingFees)}
          tone={Number(s.outstandingFees) > 0 ? 'bad' : 'good'}
          hint={Number(s.outstandingFees) > 0 ? 'Payment pending' : 'All clear'}
          icon="🧾"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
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
              <EmptyState icon="✅" title="Nothing due" message="You are up to date." />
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
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="My classes" value={s.classes} hint={data.term ? data.term.name : null} icon="🎓" />
        <Stat label="Students taught" value={fmtNumber(s.students)} icon="👥" />
        <Stat
          label="Awaiting grading"
          value={s.pendingGrading}
          tone={s.pendingGrading > 0 ? 'warn' : 'good'}
          hint="Assignment submissions"
          icon="📝"
        />
        <Stat label="My pending leave" value={s.pendingLeave} icon="🌴" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <TodayClasses classes={data.todayClasses} dayName={data.todayName} emptyHint="No teaching scheduled today." />

          <Card title="My classes" bodyClass="">
            {!data.myClasses || data.myClasses.length === 0 ? (
              <EmptyState icon="🎓" title="No classes assigned" message="Ask the administration to assign you to a class." />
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
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
        <Stat label="Students" value={fmtNumber(s.students)} icon="👨‍🎓" />
        <Stat label="Staff" value={fmtNumber(s.staff)} icon="👩‍🏫" />
        <Stat label="Programmes" value={s.programs} icon="🎯" />
        <Stat label="Courses" value={s.courses} icon="📖" />
        <Stat label="Departments" value={s.departments} icon="🏛" />
        <Stat label="Library titles" value={fmtNumber(s.books)} icon="📗" />
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Collected this month" value={fmtMoney(f.this_month)} tone="good" icon="💳" />
        <Stat label="Outstanding fees" value={fmtMoney(f.outstanding)} tone={Number(f.outstanding) > 0 ? 'warn' : 'good'} icon="🧾" />
        <Stat label="Expenses this month" value={fmtMoney(f.expenses_this_month)} icon="📉" />
        <Stat
          label="Attendance today"
          value={fmtPercent(data.attendanceToday && data.attendanceToday.percent)}
          tone={percentTone(data.attendanceToday && data.attendanceToday.percent)}
          hint={`${(data.attendanceToday && data.attendanceToday.sessions) || 0} registers taken`}
          icon="✔"
        />
      </div>

      {(p.leave_requests > 0 || p.complaints > 0 || p.overdue_books > 0 || p.overdue_invoices > 0) && (
        <div className="mb-5 flex flex-wrap gap-2">
          {p.leave_requests > 0 && <Link to="/hr/leave" className="btn-secondary btn-sm">🌴 {p.leave_requests} leave request(s)</Link>}
          {p.complaints > 0 && <Link to="/complaints" className="btn-secondary btn-sm">🛎 {p.complaints} open complaint(s)</Link>}
          {p.overdue_books > 0 && <Link to="/library" className="btn-secondary btn-sm">📗 {p.overdue_books} overdue book(s)</Link>}
          {p.overdue_invoices > 0 && <Link to="/finance/invoices?status=overdue" className="btn-secondary btn-sm">🧾 {p.overdue_invoices} overdue invoice(s)</Link>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Admissions, last 12 months" className="lg:col-span-2">
          {admissions.length === 0 ? (
            <EmptyState icon="📈" title="No admission history yet" message="Admit students and the trend will build here." />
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
            <EmptyState icon="👥" title="No students yet" />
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
            <EmptyState icon="🎯" title="No programmes yet" />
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

export default function Dashboard() {
  const { user, portal } = useAuth();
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
      <PageHeader
        title={`${greeting}${firstName ? `, ${firstName}` : ''}`}
        subtitle={data && data.term
          ? `${data.term.name} · ${fmtDate(data.term.start_date)} to ${fmtDate(data.term.end_date)}`
          : 'No academic term is marked as current yet.'}
      />

      {loading && <Loading rows={6} />}
      {error && <ErrorState error={error} onRetry={refetch} />}

      {data && !loading && (
        <>
          {data.portal === 'student' && <StudentDashboard data={data} />}
          {data.portal === 'guardian' && (
            <>
              {data.ward && (
                <div className="mb-4 rounded-xl border border-brand-500/30 bg-brand-50 px-4 py-3 text-sm dark:bg-brand-950/40">
                  Viewing <strong>{data.ward.full_name}</strong>
                  {data.ward.program_name && ` · ${data.ward.program_name}`}
                  {data.ward.section_name && ` · Section ${data.ward.section_name}`}
                  {data.ward.admission_no && ` · ${data.ward.admission_no}`}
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
