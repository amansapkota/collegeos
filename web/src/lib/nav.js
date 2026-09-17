// The single source of truth for navigation. The sidebar, the mobile menu and
// the command palette all read this list, so a new screen is reachable from
// every one of them the moment it is added here - and cannot be added to one
// and quietly missed by the others.
//
// `perm` is any-of: the item shows when the person holds at least one. `roles`
// narrows further when a screen only makes sense for a particular portal.

export const NAV = [
  {
    section: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: '▤', end: true },
      { to: '/timetable', label: 'Timetable', icon: '🗓', perm: ['timetable.view'] },
      { to: '/calendar', label: 'Academic calendar', icon: '📅', perm: ['calendar.view'] },
      { to: '/notices', label: 'Notices', icon: '📢', perm: ['notices.view'] },
      { to: '/messages', label: 'Messages', icon: '💬', perm: ['messages.view'] },
      { to: '/account', label: 'My account', icon: '👤' },
    ],
  },
  {
    section: 'Learning',
    items: [
      { to: '/classes', label: 'Classes', icon: '🎓', perm: ['offerings.view'] },
      { to: '/materials', label: 'Notes & materials', icon: '📚', perm: ['materials.view'] },
      { to: '/assignments', label: 'Assignments', icon: '📝', perm: ['assignments.view'] },
      { to: '/quizzes', label: 'Quizzes', icon: '❓', perm: ['quizzes.view', 'quizzes.attempt'] },
      { to: '/attendance', label: 'Attendance', icon: '✔', perm: ['attendance.view'] },
      { to: '/insights/attendance', label: 'Attendance alerts', icon: '⚠', perm: ['attendance.report'] },
    ],
  },
  {
    section: 'Examinations',
    items: [
      { to: '/exams', label: 'Exams', icon: '📋', perm: ['exams.view'] },
      { to: '/marks', label: 'Marks entry', icon: '✎', perm: ['marks.manage'] },
      { to: '/results', label: 'Results', icon: '🏅', perm: ['results.view'] },
      { to: '/question-bank', label: 'Question bank', icon: '🗃', perm: ['questions.view'] },
    ],
  },
  {
    section: 'People',
    items: [
      { to: '/students', label: 'Students', icon: '👨‍🎓', perm: ['students.view'] },
      { to: '/staff', label: 'Staff & faculty', icon: '👩‍🏫', perm: ['staff.view'] },
      { to: '/guardians', label: 'Guardians', icon: '👪', perm: ['guardians.view'] },
    ],
  },
  {
    section: 'Academics',
    items: [
      { to: '/academics/departments', label: 'Departments', icon: '🏛', perm: ['academics.view'] },
      { to: '/academics/programs', label: 'Programmes', icon: '🎯', perm: ['academics.view'] },
      { to: '/academics/courses', label: 'Courses', icon: '📖', perm: ['academics.view'] },
      { to: '/academics/batches', label: 'Batches & sections', icon: '🧩', perm: ['academics.view'] },
      { to: '/academics/terms', label: 'Years & terms', icon: '⏳', perm: ['academics.view'] },
      { to: '/academics/rooms', label: 'Rooms', icon: '🚪', perm: ['academics.view'] },
      { to: '/academics/campuses', label: 'Campuses', icon: '🏫', perm: ['academics.view'] },
    ],
  },
  {
    section: 'Finance',
    items: [
      { to: '/finance/invoices', label: 'Invoices', icon: '🧾', perm: ['invoices.view'] },
      { to: '/finance/payments', label: 'Payments', icon: '💳', perm: ['payments.view'] },
      { to: '/finance/fees', label: 'Fee structures', icon: '🏷', perm: ['fees.view'] },
      { to: '/finance/expenses', label: 'Expenses', icon: '📉', perm: ['expenses.view'] },
      { to: '/finance/scholarships', label: 'Scholarships', icon: '🎁', perm: ['fees.view'] },
    ],
  },
  {
    section: 'People operations',
    items: [
      { to: '/hr/leave', label: 'Leave', icon: '🌴', perm: ['leave.view', 'leave.apply'] },
      { to: '/hr/payroll', label: 'Payroll', icon: '💰', perm: ['payroll.view'] },
      { to: '/hr/payslips', label: 'My payslips', icon: '🧮', roles: ['faculty', 'hod', 'admin', 'librarian', 'accountant', 'hr'] },
    ],
  },
  {
    section: 'Services',
    items: [
      { to: '/library', label: 'Library', icon: '📗', perm: ['library.view'] },
      { to: '/library/my-books', label: 'My books', icon: '🔖', perm: ['library.view'] },
      { to: '/documents', label: 'Documents', icon: '📄', perm: ['documents.view'] },
      { to: '/internships', label: 'Projects & internships', icon: '🧪', perm: ['internships.view'] },
      { to: '/complaints', label: 'Complaints & feedback', icon: '🛎', perm: ['complaints.view', 'complaints.submit'] },
    ],
  },
  {
    section: 'Administration',
    items: [
      { to: '/reports', label: 'Reports & analytics', icon: '📊', perm: ['reports.view'] },
      { to: '/users', label: 'Users', icon: '🔑', perm: ['users.view'] },
      { to: '/roles', label: 'Roles & permissions', icon: '🛡', perm: ['roles.view'] },
      { to: '/settings', label: 'Settings', icon: '⚙', perm: ['settings.view'] },
      { to: '/settings/integrations', label: 'Integrations', icon: '🔌', perm: ['settings.view'] },
      { to: '/audit', label: 'Audit log', icon: '🕵', perm: ['audit.view'] },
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
