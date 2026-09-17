// The single source of truth for navigation. The sidebar, the mobile menu and
// the command palette all read this list, so a new screen is reachable from
// every one of them the moment it is added here - and cannot be added to one
// and quietly missed by the others.
//
// `perm` is any-of: the item shows when the person holds at least one. `roles`
// narrows further when a screen only makes sense for a particular portal.
import {
  LayoutDashboard, CalendarClock, CalendarDays, Megaphone, MessagesSquare, UserRound,
  GraduationCap, BookOpen, NotebookPen, ListChecks, ClipboardCheck, TriangleAlert,
  ClipboardList, PenLine, Award, Database, Activity, CalendarCheck,
  Users, UserCog, HeartHandshake, IdCard, ScanLine,
  Building2, Target, BookMarked, Blocks, Hourglass, DoorOpen, School,
  Receipt, CreditCard, Tags, TrendingDown, BadgePercent,
  Palmtree, Wallet, FileSpreadsheet,
  Library, Bookmark, FileText, FlaskConical, MessageSquareWarning,
  BarChart3, KeyRound, ShieldCheck, Settings, Plug, ScrollText, Inbox,
} from 'lucide-react';

export const NAV = [
  {
    section: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/timetable', label: 'Timetable', icon: CalendarClock, perm: ['timetable.view'] },
      { to: '/calendar', label: 'Academic calendar', icon: CalendarDays, perm: ['calendar.view'] },
      { to: '/notices', label: 'Notices', icon: Megaphone, perm: ['notices.view'] },
      { to: '/messages', label: 'Messages', icon: MessagesSquare, perm: ['messages.view'] },
      { to: '/account', label: 'My account', icon: UserRound },
    ],
  },
  {
    section: 'Learning',
    items: [
      { to: '/classes', label: 'Classes', icon: GraduationCap, perm: ['offerings.view'] },
      { to: '/materials', label: 'Notes & materials', icon: BookOpen, perm: ['materials.view'] },
      { to: '/assignments', label: 'Assignments', icon: NotebookPen, perm: ['assignments.view'] },
      { to: '/quizzes', label: 'Quizzes', icon: ListChecks, perm: ['quizzes.view', 'quizzes.attempt'] },
      { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, perm: ['attendance.view'] },
      { to: '/attendance/daily', label: 'Daily attendance', icon: CalendarCheck, perm: ['attendance.view'] },
      { to: '/insights/attendance', label: 'Attendance alerts', icon: TriangleAlert, perm: ['attendance.report'] },
      { to: '/attendance/live', label: 'Live check-ins', icon: Activity, perm: ['attendance.report'] },
    ],
  },
  {
    section: 'Examinations',
    items: [
      { to: '/exams', label: 'Exams', icon: ClipboardList, perm: ['exams.view'] },
      { to: '/marks', label: 'Marks entry', icon: PenLine, perm: ['marks.manage'] },
      { to: '/results', label: 'Results', icon: Award, perm: ['results.view'] },
      { to: '/question-bank', label: 'Question bank', icon: Database, perm: ['questions.view'] },
    ],
  },
  {
    section: 'People',
    items: [
      { to: '/students', label: 'Students', icon: Users, perm: ['students.view'] },
      { to: '/staff', label: 'Staff & faculty', icon: UserCog, perm: ['staff.view'] },
      { to: '/guardians', label: 'Guardians', icon: HeartHandshake, perm: ['guardians.view'] },
      { to: '/id-cards', label: 'ID cards', icon: IdCard, perm: ['idcards.view'] },
    ],
  },
  {
    section: 'Academics',
    items: [
      { to: '/academics/departments', label: 'Departments', icon: Building2, perm: ['academics.view'] },
      { to: '/academics/programs', label: 'Programmes', icon: Target, perm: ['academics.view'] },
      { to: '/academics/courses', label: 'Courses', icon: BookMarked, perm: ['academics.view'] },
      { to: '/academics/batches', label: 'Batches & sections', icon: Blocks, perm: ['academics.view'] },
      { to: '/academics/terms', label: 'Years & terms', icon: Hourglass, perm: ['academics.view'] },
      { to: '/academics/rooms', label: 'Rooms', icon: DoorOpen, perm: ['academics.view'] },
      { to: '/academics/campuses', label: 'Campuses', icon: School, perm: ['academics.view'] },
    ],
  },
  {
    section: 'Finance',
    items: [
      { to: '/finance/invoices', label: 'Invoices', icon: Receipt, perm: ['invoices.view'] },
      { to: '/finance/payments', label: 'Payments', icon: CreditCard, perm: ['payments.view'] },
      { to: '/finance/fees', label: 'Fee structures', icon: Tags, perm: ['fees.view'] },
      { to: '/finance/expenses', label: 'Expenses', icon: TrendingDown, perm: ['expenses.view'] },
      { to: '/finance/scholarships', label: 'Scholarships', icon: BadgePercent, perm: ['fees.view'] },
    ],
  },
  {
    section: 'People operations',
    items: [
      { to: '/hr/leave', label: 'Leave', icon: Palmtree, perm: ['leave.view', 'leave.apply'] },
      { to: '/hr/payroll', label: 'Payroll', icon: Wallet, perm: ['payroll.view'] },
      { to: '/hr/payslips', label: 'My payslips', icon: FileSpreadsheet, roles: ['faculty', 'hod', 'admin', 'librarian', 'accountant', 'hr'] },
    ],
  },
  {
    section: 'Services',
    items: [
      { to: '/library', label: 'Library', icon: Library, perm: ['library.view'], end: true },
      { to: '/library/my-books', label: 'My books', icon: Bookmark, perm: ['library.view'] },
      { to: '/documents', label: 'Documents', icon: FileText, perm: ['documents.view'] },
      { to: '/internships', label: 'Projects & internships', icon: FlaskConical, perm: ['internships.view'] },
      { to: '/complaints', label: 'Complaints & feedback', icon: MessageSquareWarning, perm: ['complaints.view', 'complaints.submit'] },
    ],
  },
  {
    section: 'Administration',
    items: [
      { to: '/reports', label: 'Reports & analytics', icon: BarChart3, perm: ['reports.view'] },
      { to: '/users', label: 'Users', icon: KeyRound, perm: ['users.view'] },
      { to: '/roles', label: 'Roles & permissions', icon: ShieldCheck, perm: ['roles.view'] },
      { to: '/settings', label: 'Settings', icon: Settings, perm: ['settings.view'], end: true },
      { to: '/settings/integrations', label: 'Integrations', icon: Plug, perm: ['settings.view'] },
      { to: '/settings/check-in', label: 'Check-in devices', icon: ScanLine, perm: ['devices.view'] },
      { to: '/audit', label: 'Audit log', icon: ScrollText, perm: ['audit.view'] },
      { to: '/settings/demo-requests', label: 'Demo requests', icon: Inbox, roles: ['super_admin'] },
    ],
  },
];

// Filters the tree down to what this person can actually open, dropping any
// section that ends up empty.
export function visibleNav({ can, hasRole }) {
  return NAV
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.perm && !can(...item.perm)) return false;
        if (item.roles && !hasRole(...item.roles)) return false;
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);
}

export function flatNav(access) {
  return visibleNav(access).flatMap((g) => g.items.map((i) => ({ ...i, section: g.section })));
}
