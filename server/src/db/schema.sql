-- =====================================================================
-- Astra College OS — canonical schema
-- MySQL 8 / InnoDB / utf8mb4. Idempotent: every statement is CREATE IF
-- NOT EXISTS so migrate.js can be re-run on a live database safely.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Identity, access control, platform
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS campuses (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  code          VARCHAR(30)  NOT NULL UNIQUE,
  address       VARCHAR(255) NULL,
  city          VARCHAR(100) NULL,
  phone         VARCHAR(40)  NULL,
  email         VARCHAR(190) NULL,
  is_main       TINYINT(1)   NOT NULL DEFAULT 0,
  status        ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  username            VARCHAR(80)  NOT NULL UNIQUE,
  email               VARCHAR(190) NOT NULL UNIQUE,
  password_hash       VARCHAR(255) NOT NULL,
  full_name           VARCHAR(150) NOT NULL,
  phone               VARCHAR(40)  NULL,
  avatar_path         VARCHAR(255) NULL,
  campus_id           INT          NULL,
  status              ENUM('active','inactive','suspended') NOT NULL DEFAULT 'active',
  must_change_password TINYINT(1)  NOT NULL DEFAULT 0,
  last_login_at       DATETIME     NULL,
  last_login_ip       VARCHAR(64)  NULL,
  failed_attempts     INT          NOT NULL DEFAULT 0,
  locked_until        DATETIME     NULL,
  created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL,
  INDEX idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roles (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80)  NOT NULL,
  slug        VARCHAR(60)  NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  is_system   TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  slug        VARCHAR(100) NOT NULL UNIQUE,
  module      VARCHAR(60)  NOT NULL,
  description VARCHAR(255) NULL,
  INDEX idx_perm_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       INT NOT NULL,
  permission_id INT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INT NOT NULL,
  role_id INT NOT NULL,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Refresh tokens are stored hashed so a database read cannot mint a session.
CREATE TABLE IF NOT EXISTS user_tokens (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  token_hash  CHAR(64)    NOT NULL UNIQUE,
  kind        ENUM('refresh','reset','invite','verify') NOT NULL DEFAULT 'refresh',
  expires_at  DATETIME    NOT NULL,
  revoked_at  DATETIME    NULL,
  user_agent  VARCHAR(255) NULL,
  ip          VARCHAR(64)  NULL,
  created_at  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ut_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_ut_user_kind (user_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT          NULL,
  actor_name  VARCHAR(150) NULL,
  action      VARCHAR(80)  NOT NULL,
  entity      VARCHAR(80)  NULL,
  entity_id   VARCHAR(64)  NULL,
  meta        JSON         NULL,
  ip          VARCHAR(64)  NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_audit_created (created_at),
  INDEX idx_audit_entity (entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  `key`      VARCHAR(100) PRIMARY KEY,
  `group`    VARCHAR(60)  NOT NULL DEFAULT 'general',
  value      JSON         NULL,
  updated_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 2. Academic structure
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS academic_years (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(60) NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  is_current TINYINT(1) NOT NULL DEFAULT 0,
  status     ENUM('planned','active','closed') NOT NULL DEFAULT 'planned',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS terms (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  academic_year_id INT NOT NULL,
  name             VARCHAR(60) NOT NULL,
  number           INT NOT NULL DEFAULT 1,
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  is_current       TINYINT(1) NOT NULL DEFAULT 0,
  status           ENUM('planned','active','closed') NOT NULL DEFAULT 'planned',
  CONSTRAINT fk_term_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE CASCADE,
  UNIQUE KEY uq_term (academic_year_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS departments (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  campus_id    INT NULL,
  name         VARCHAR(150) NOT NULL,
  code         VARCHAR(30)  NOT NULL UNIQUE,
  head_user_id INT NULL,
  description  TEXT NULL,
  status       ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dept_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL,
  CONSTRAINT fk_dept_head FOREIGN KEY (head_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS programs (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  department_id   INT NOT NULL,
  name            VARCHAR(150) NOT NULL,
  code            VARCHAR(30)  NOT NULL UNIQUE,
  level           ENUM('certificate','diploma','bachelor','master','phd') NOT NULL DEFAULT 'bachelor',
  duration_years  DECIMAL(3,1) NOT NULL DEFAULT 4.0,
  total_terms     INT NOT NULL DEFAULT 8,
  required_credits DECIMAL(6,2) NULL,
  affiliation     VARCHAR(150) NULL,
  description     TEXT NULL,
  status          ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_prog_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS batches (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  program_id INT NOT NULL,
  name       VARCHAR(80) NOT NULL,
  intake_year INT NOT NULL,
  start_date DATE NULL,
  end_date   DATE NULL,
  status     ENUM('upcoming','running','graduated','archived') NOT NULL DEFAULT 'running',
  CONSTRAINT fk_batch_prog FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE CASCADE,
  UNIQUE KEY uq_batch (program_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sections (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  batch_id  INT NOT NULL,
  name      VARCHAR(40) NOT NULL,
  capacity  INT NOT NULL DEFAULT 60,
  CONSTRAINT fk_sec_batch FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
  UNIQUE KEY uq_section (batch_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rooms (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  campus_id INT NULL,
  name      VARCHAR(80) NOT NULL,
  code      VARCHAR(30) NULL,
  capacity  INT NOT NULL DEFAULT 40,
  type      ENUM('lecture','lab','seminar','hall','other') NOT NULL DEFAULT 'lecture',
  CONSTRAINT fk_room_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courses (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  program_id   INT NOT NULL,
  code         VARCHAR(40) NOT NULL,
  title        VARCHAR(190) NOT NULL,
  credit_hours DECIMAL(4,1) NOT NULL DEFAULT 3.0,
  term_number  INT NOT NULL DEFAULT 1,
  type         ENUM('core','elective','project','internship') NOT NULL DEFAULT 'core',
  theory_marks INT NOT NULL DEFAULT 80,
  practical_marks INT NOT NULL DEFAULT 20,
  pass_marks   INT NOT NULL DEFAULT 40,
  description  TEXT NULL,
  syllabus_path VARCHAR(255) NULL,
  status       ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_course_prog FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE CASCADE,
  UNIQUE KEY uq_course (program_id, code),
  INDEX idx_course_term (program_id, term_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 3. People — students, guardians, staff
-- Every person is a row in `users` (that is what logs in); these tables
-- hold the role-specific detail and are keyed by user_id.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS students (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  user_id          INT NOT NULL UNIQUE,
  admission_no     VARCHAR(50) NOT NULL UNIQUE,
  roll_no          VARCHAR(50) NULL,
  registration_no  VARCHAR(60) NULL,
  symbol_no        VARCHAR(60) NULL,
  program_id       INT NULL,
  batch_id         INT NULL,
  section_id       INT NULL,
  current_term     INT NOT NULL DEFAULT 1,
  admission_date   DATE NULL,
  dob              DATE NULL,
  gender           ENUM('male','female','other') NULL,
  blood_group      VARCHAR(10) NULL,
  nationality      VARCHAR(60) NULL,
  religion         VARCHAR(60) NULL,
  address_current  VARCHAR(255) NULL,
  address_permanent VARCHAR(255) NULL,
  emergency_contact VARCHAR(120) NULL,
  previous_school  VARCHAR(190) NULL,
  status           ENUM('active','graduated','dropped','suspended','transferred') NOT NULL DEFAULT 'active',
  notes            TEXT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_stu_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_stu_prog FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE SET NULL,
  CONSTRAINT fk_stu_batch FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE SET NULL,
  CONSTRAINT fk_stu_sec FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL,
  INDEX idx_stu_lookup (program_id, batch_id, section_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS guardians (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NULL UNIQUE,
  full_name  VARCHAR(150) NOT NULL,
  relation   VARCHAR(40) NOT NULL DEFAULT 'guardian',
  phone      VARCHAR(40) NULL,
  email      VARCHAR(190) NULL,
  occupation VARCHAR(120) NULL,
  address    VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_grd_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_guardians (
  student_id  INT NOT NULL,
  guardian_id INT NOT NULL,
  is_primary  TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (student_id, guardian_id),
  CONSTRAINT fk_sg_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_sg_grd FOREIGN KEY (guardian_id) REFERENCES guardians(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  user_id         INT NOT NULL UNIQUE,
  employee_id     VARCHAR(50) NOT NULL UNIQUE,
  department_id   INT NULL,
  designation     VARCHAR(120) NULL,
  staff_type      ENUM('faculty','admin','support','management') NOT NULL DEFAULT 'faculty',
  employment_type ENUM('full_time','part_time','contract','visiting') NOT NULL DEFAULT 'full_time',
  join_date       DATE NULL,
  end_date        DATE NULL,
  qualification   VARCHAR(255) NULL,
  specialization  VARCHAR(190) NULL,
  experience_years DECIMAL(4,1) NULL,
  dob             DATE NULL,
  gender          ENUM('male','female','other') NULL,
  address         VARCHAR(255) NULL,
  bank_account    VARCHAR(80) NULL,
  bank_name       VARCHAR(120) NULL,
  pan_no          VARCHAR(40) NULL,
  basic_salary    DECIMAL(12,2) NOT NULL DEFAULT 0,
  status          ENUM('active','on_leave','resigned','terminated') NOT NULL DEFAULT 'active',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_staff_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 4. Course offerings (a course actually taught in a term) + enrolment
-- faculty_id points at users(id): the teacher who signs in is the teacher
-- who owns the class, so there is no staff->user hop on every query.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS course_offerings (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  course_id    INT NOT NULL,
  term_id      INT NOT NULL,
  section_id   INT NULL,
  faculty_id   INT NULL,
  room_id      INT NULL,
  max_students INT NULL,
  status       ENUM('planned','running','completed','cancelled') NOT NULL DEFAULT 'running',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_off_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_off_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE,
  CONSTRAINT fk_off_sec FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL,
  CONSTRAINT fk_off_fac FOREIGN KEY (faculty_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_off_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
  UNIQUE KEY uq_offering (course_id, term_id, section_id),
  INDEX idx_off_faculty (faculty_id, term_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS enrollments (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  offering_id INT NOT NULL,
  status     ENUM('enrolled','dropped','completed','failed') NOT NULL DEFAULT 'enrolled',
  enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dropped_at DATETIME NULL,
  CONSTRAINT fk_enr_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_enr_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  UNIQUE KEY uq_enrollment (student_id, offering_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS timetable_slots (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  offering_id INT NOT NULL,
  day_of_week TINYINT NOT NULL,        -- 0=Sunday .. 6=Saturday
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  room_id     INT NULL,
  kind        ENUM('lecture','lab','tutorial') NOT NULL DEFAULT 'lecture',
  CONSTRAINT fk_tt_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_tt_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
  INDEX idx_tt_day (day_of_week, start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 5. Attendance
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  -- A register is either for one class meeting (offering_id) or for a whole
  -- section on a given day (section_id). Colleges run one way or the other,
  -- and some run both, so both live in the same table and the same records
  -- hang off them - attendance percentages stay one calculation.
  offering_id INT NULL,
  section_id  INT NULL,
  kind        ENUM('subject','daily') NOT NULL DEFAULT 'subject',
  session_date DATE NOT NULL,
  period      VARCHAR(30) NULL,
  topic       VARCHAR(255) NULL,
  taken_by    INT NULL,
  status      ENUM('open','submitted','locked') NOT NULL DEFAULT 'submitted',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_as_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_as_section FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
  CONSTRAINT fk_as_user FOREIGN KEY (taken_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_att_session (offering_id, session_date, period),
  UNIQUE KEY uq_daily_session (section_id, session_date, kind),
  INDEX idx_as_date (session_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance_records (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  session_id INT NOT NULL,
  student_id INT NOT NULL,
  status     ENUM('present','absent','late','excused') NOT NULL DEFAULT 'present',
  remarks    VARCHAR(255) NULL,
  CONSTRAINT fk_ar_sess FOREIGN KEY (session_id) REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_ar_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE KEY uq_att_record (session_id, student_id),
  INDEX idx_ar_student (student_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff_attendance (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  staff_id  INT NOT NULL,
  work_date DATE NOT NULL,
  check_in  TIME NULL,
  check_out TIME NULL,
  status    ENUM('present','absent','late','leave','holiday','half_day') NOT NULL DEFAULT 'present',
  remarks   VARCHAR(255) NULL,
  CONSTRAINT fk_sa_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  UNIQUE KEY uq_staff_att (staff_id, work_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 6. LMS — materials, assignments, submissions
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS course_materials (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  offering_id INT NOT NULL,
  title       VARCHAR(190) NOT NULL,
  description TEXT NULL,
  kind        ENUM('file','link','video','note') NOT NULL DEFAULT 'file',
  file_path   VARCHAR(400) NULL,
  file_name   VARCHAR(255) NULL,
  file_size   BIGINT NULL,
  mime_type   VARCHAR(120) NULL,
  url         VARCHAR(500) NULL,
  week_number INT NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  uploaded_by INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mat_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_mat_user FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_mat_off (offering_id, is_published)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assignments (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  offering_id  INT NOT NULL,
  title        VARCHAR(190) NOT NULL,
  description  TEXT NULL,
  instructions TEXT NULL,
  max_marks    DECIMAL(6,2) NOT NULL DEFAULT 100,
  weight       DECIMAL(5,2) NULL,
  due_at       DATETIME NULL,
  allow_late   TINYINT(1) NOT NULL DEFAULT 1,
  attachment_path VARCHAR(400) NULL,
  attachment_name VARCHAR(255) NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  created_by   INT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_asg_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_asg_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_asg_due (offering_id, due_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  assignment_id INT NOT NULL,
  student_id    INT NOT NULL,
  content       TEXT NULL,
  file_path     VARCHAR(400) NULL,
  file_name     VARCHAR(255) NULL,
  submitted_at  DATETIME NULL,
  is_late       TINYINT(1) NOT NULL DEFAULT 0,
  marks         DECIMAL(6,2) NULL,
  feedback      TEXT NULL,
  graded_by     INT NULL,
  graded_at     DATETIME NULL,
  status        ENUM('draft','submitted','graded','returned') NOT NULL DEFAULT 'submitted',
  CONSTRAINT fk_sub_asg FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_grader FOREIGN KEY (graded_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_submission (assignment_id, student_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 7. Examinations, question bank, online quizzes, results
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exam_types (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80) NOT NULL UNIQUE,
  slug        VARCHAR(60) NOT NULL UNIQUE,
  weight      DECIMAL(5,2) NOT NULL DEFAULT 100,
  counts_toward ENUM('internal','external','none') NOT NULL DEFAULT 'internal',
  description VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS exams (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  exam_type_id INT NOT NULL,
  term_id      INT NOT NULL,
  name         VARCHAR(150) NOT NULL,
  start_date   DATE NULL,
  end_date     DATE NULL,
  status       ENUM('draft','scheduled','ongoing','completed','published') NOT NULL DEFAULT 'draft',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exam_type FOREIGN KEY (exam_type_id) REFERENCES exam_types(id) ON DELETE CASCADE,
  CONSTRAINT fk_exam_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS exam_schedules (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  exam_id     INT NOT NULL,
  offering_id INT NOT NULL,
  exam_date   DATE NULL,
  start_time  TIME NULL,
  end_time    TIME NULL,
  room_id     INT NULL,
  max_marks   DECIMAL(6,2) NOT NULL DEFAULT 100,
  pass_marks  DECIMAL(6,2) NOT NULL DEFAULT 40,
  invigilator_id INT NULL,
  CONSTRAINT fk_es_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_es_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_es_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
  CONSTRAINT fk_es_inv FOREIGN KEY (invigilator_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_exam_schedule (exam_id, offering_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS marks (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  exam_schedule_id INT NOT NULL,
  student_id       INT NOT NULL,
  marks_obtained   DECIMAL(6,2) NULL,
  is_absent        TINYINT(1) NOT NULL DEFAULT 0,
  remarks          VARCHAR(255) NULL,
  entered_by       INT NULL,
  entered_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_mk_sched FOREIGN KEY (exam_schedule_id) REFERENCES exam_schedules(id) ON DELETE CASCADE,
  CONSTRAINT fk_mk_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_mk_user FOREIGN KEY (entered_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_mark (exam_schedule_id, student_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS grade_scales (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  grade       VARCHAR(5) NOT NULL,
  min_percent DECIMAL(5,2) NOT NULL,
  max_percent DECIMAL(5,2) NOT NULL,
  grade_point DECIMAL(4,2) NOT NULL,
  remarks     VARCHAR(80) NULL,
  is_pass     TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_grade (grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per student per course per term: the consolidated record that
-- transcripts and GPA are computed from.
CREATE TABLE IF NOT EXISTS results (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  student_id     INT NOT NULL,
  offering_id    INT NOT NULL,
  term_id        INT NOT NULL,
  internal_marks DECIMAL(6,2) NULL,
  external_marks DECIMAL(6,2) NULL,
  total_marks    DECIMAL(6,2) NULL,
  percentage     DECIMAL(5,2) NULL,
  grade          VARCHAR(5) NULL,
  grade_point    DECIMAL(4,2) NULL,
  credit_hours   DECIMAL(4,1) NULL,
  is_pass        TINYINT(1) NULL,
  status         ENUM('draft','published','withheld') NOT NULL DEFAULT 'draft',
  computed_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_res_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_res_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_res_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE,
  UNIQUE KEY uq_result (student_id, offering_id),
  INDEX idx_res_term (student_id, term_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS term_results (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  student_id   INT NOT NULL,
  term_id      INT NOT NULL,
  credits_earned DECIMAL(6,2) NULL,
  credits_attempted DECIMAL(6,2) NULL,
  gpa          DECIMAL(4,2) NULL,
  cgpa         DECIMAL(4,2) NULL,
  percentage   DECIMAL(5,2) NULL,
  rank_in_batch INT NULL,
  remarks      VARCHAR(120) NULL,
  status       ENUM('draft','published') NOT NULL DEFAULT 'draft',
  computed_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_tr_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_tr_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE,
  UNIQUE KEY uq_term_result (student_id, term_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS questions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  course_id   INT NULL,
  question_text TEXT NOT NULL,
  kind        ENUM('mcq','multi','truefalse','short','long') NOT NULL DEFAULT 'mcq',
  options     JSON NULL,
  correct     JSON NULL,
  answer_text TEXT NULL,
  marks       DECIMAL(5,2) NOT NULL DEFAULT 1,
  difficulty  ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
  topic       VARCHAR(150) NULL,
  explanation TEXT NULL,
  created_by  INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_q_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  CONSTRAINT fk_q_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_q_course (course_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quizzes (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  offering_id   INT NOT NULL,
  title         VARCHAR(190) NOT NULL,
  description   TEXT NULL,
  duration_min  INT NOT NULL DEFAULT 30,
  total_marks   DECIMAL(6,2) NOT NULL DEFAULT 0,
  pass_marks    DECIMAL(6,2) NULL,
  opens_at      DATETIME NULL,
  closes_at     DATETIME NULL,
  attempts_allowed INT NOT NULL DEFAULT 1,
  shuffle_questions TINYINT(1) NOT NULL DEFAULT 1,
  show_results  ENUM('never','after_submit','after_close') NOT NULL DEFAULT 'after_close',
  is_published  TINYINT(1) NOT NULL DEFAULT 0,
  created_by    INT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_qz_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_qz_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quiz_questions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  quiz_id     INT NOT NULL,
  question_id INT NOT NULL,
  marks       DECIMAL(5,2) NOT NULL DEFAULT 1,
  sort_order  INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_qq_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
  CONSTRAINT fk_qq_q FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE KEY uq_quiz_question (quiz_id, question_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  quiz_id     INT NOT NULL,
  student_id  INT NOT NULL,
  attempt_no  INT NOT NULL DEFAULT 1,
  started_at  DATETIME NOT NULL,
  submitted_at DATETIME NULL,
  score       DECIMAL(6,2) NULL,
  auto_score  DECIMAL(6,2) NULL,
  status      ENUM('in_progress','submitted','graded','expired') NOT NULL DEFAULT 'in_progress',
  ip          VARCHAR(64) NULL,
  CONSTRAINT fk_qa_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
  CONSTRAINT fk_qa_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE KEY uq_attempt (quiz_id, student_id, attempt_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quiz_answers (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  attempt_id       INT NOT NULL,
  quiz_question_id INT NOT NULL,
  answer           JSON NULL,
  answer_text      TEXT NULL,
  is_correct       TINYINT(1) NULL,
  marks_awarded    DECIMAL(5,2) NULL,
  feedback         VARCHAR(255) NULL,
  CONSTRAINT fk_qans_att FOREIGN KEY (attempt_id) REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  CONSTRAINT fk_qans_qq FOREIGN KEY (quiz_question_id) REFERENCES quiz_questions(id) ON DELETE CASCADE,
  UNIQUE KEY uq_quiz_answer (attempt_id, quiz_question_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 8. Finance — fee structures, invoices, payments, expenses
-- Money is DECIMAL everywhere. Never FLOAT.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fee_heads (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL UNIQUE,
  code        VARCHAR(40) NULL,
  description VARCHAR(255) NULL,
  is_recurring TINYINT(1) NOT NULL DEFAULT 1,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fee_structures (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(150) NOT NULL,
  program_id  INT NULL,
  batch_id    INT NULL,
  term_number INT NULL,
  total       DECIMAL(12,2) NOT NULL DEFAULT 0,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fs_prog FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE CASCADE,
  CONSTRAINT fk_fs_batch FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fee_structure_items (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  fee_structure_id INT NOT NULL,
  fee_head_id      INT NOT NULL,
  amount           DECIMAL(12,2) NOT NULL DEFAULT 0,
  CONSTRAINT fk_fsi_fs FOREIGN KEY (fee_structure_id) REFERENCES fee_structures(id) ON DELETE CASCADE,
  CONSTRAINT fk_fsi_head FOREIGN KEY (fee_head_id) REFERENCES fee_heads(id) ON DELETE CASCADE,
  UNIQUE KEY uq_fsi (fee_structure_id, fee_head_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS scholarships (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  student_id  INT NOT NULL,
  name        VARCHAR(150) NOT NULL,
  kind        ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
  value       DECIMAL(12,2) NOT NULL DEFAULT 0,
  reason      VARCHAR(255) NULL,
  valid_from  DATE NULL,
  valid_to    DATE NULL,
  approved_by INT NULL,
  status      ENUM('pending','approved','rejected','expired') NOT NULL DEFAULT 'approved',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sch_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_sch_user FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  invoice_no  VARCHAR(50) NOT NULL UNIQUE,
  student_id  INT NOT NULL,
  term_id     INT NULL,
  title       VARCHAR(190) NULL,
  issue_date  DATE NOT NULL,
  due_date    DATE NULL,
  subtotal    DECIMAL(12,2) NOT NULL DEFAULT 0,
  discount    DECIMAL(12,2) NOT NULL DEFAULT 0,
  total       DECIMAL(12,2) NOT NULL DEFAULT 0,
  paid        DECIMAL(12,2) NOT NULL DEFAULT 0,
  balance     DECIMAL(12,2) NOT NULL DEFAULT 0,
  status      ENUM('draft','unpaid','partial','paid','overdue','cancelled') NOT NULL DEFAULT 'unpaid',
  notes       TEXT NULL,
  created_by  INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_inv_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_inv_status (status, due_date),
  INDEX idx_inv_student (student_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_items (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id  INT NOT NULL,
  fee_head_id INT NULL,
  description VARCHAR(255) NOT NULL,
  quantity    DECIMAL(8,2) NOT NULL DEFAULT 1,
  amount      DECIMAL(12,2) NOT NULL DEFAULT 0,
  CONSTRAINT fk_ii_inv FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_ii_head FOREIGN KEY (fee_head_id) REFERENCES fee_heads(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  receipt_no  VARCHAR(50) NOT NULL UNIQUE,
  invoice_id  INT NULL,
  student_id  INT NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  method      ENUM('cash','bank','cheque','esewa','khalti','fonepay','card','online','other') NOT NULL DEFAULT 'cash',
  reference   VARCHAR(120) NULL,
  gateway_txn VARCHAR(190) NULL,
  paid_at     DATETIME NOT NULL,
  received_by INT NULL,
  notes       VARCHAR(255) NULL,
  status      ENUM('pending','confirmed','failed','refunded') NOT NULL DEFAULT 'confirmed',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pay_inv FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  CONSTRAINT fk_pay_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_pay_user FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_pay_date (paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expense_categories (
  id   INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NULL,
  title       VARCHAR(190) NOT NULL,
  description TEXT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  spent_on    DATE NOT NULL,
  paid_to     VARCHAR(150) NULL,
  voucher_no  VARCHAR(60) NULL,
  recorded_by INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exp_cat FOREIGN KEY (category_id) REFERENCES expense_categories(id) ON DELETE SET NULL,
  CONSTRAINT fk_exp_user FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_exp_date (spent_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 9. HR — leave and payroll
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS leave_types (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(80) NOT NULL UNIQUE,
  days_per_year DECIMAL(5,1) NOT NULL DEFAULT 0,
  applies_to    ENUM('staff','student','both') NOT NULL DEFAULT 'staff',
  is_paid       TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_applications (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  user_id       INT NOT NULL,
  leave_type_id INT NOT NULL,
  from_date     DATE NOT NULL,
  to_date       DATE NOT NULL,
  days          DECIMAL(5,1) NOT NULL DEFAULT 1,
  reason        TEXT NULL,
  attachment_path VARCHAR(400) NULL,
  status        ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  reviewed_by   INT NULL,
  reviewed_at   DATETIME NULL,
  review_remarks VARCHAR(255) NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_la_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_la_type FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE CASCADE,
  CONSTRAINT fk_la_rev FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_la_status (status, from_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payroll_periods (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(80) NOT NULL UNIQUE,
  year       INT NOT NULL,
  month      INT NOT NULL,
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  status     ENUM('open','processing','closed','paid') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payslips (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  period_id  INT NOT NULL,
  staff_id   INT NOT NULL,
  basic      DECIMAL(12,2) NOT NULL DEFAULT 0,
  allowances JSON NULL,
  deductions JSON NULL,
  gross      DECIMAL(12,2) NOT NULL DEFAULT 0,
  total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0,
  net        DECIMAL(12,2) NOT NULL DEFAULT 0,
  days_present DECIMAL(5,1) NULL,
  status     ENUM('draft','approved','paid') NOT NULL DEFAULT 'draft',
  paid_at    DATETIME NULL,
  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ps_period FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  UNIQUE KEY uq_payslip (period_id, staff_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 10. Library
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS book_categories (
  id   INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS books (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  accession_no  VARCHAR(60) NULL UNIQUE,
  isbn          VARCHAR(30) NULL,
  title         VARCHAR(255) NOT NULL,
  author        VARCHAR(190) NULL,
  publisher     VARCHAR(190) NULL,
  edition       VARCHAR(60) NULL,
  category_id   INT NULL,
  language      VARCHAR(60) NULL,
  shelf         VARCHAR(60) NULL,
  total_copies  INT NOT NULL DEFAULT 1,
  available_copies INT NOT NULL DEFAULT 1,
  price         DECIMAL(10,2) NULL,
  cover_path    VARCHAR(400) NULL,
  ebook_path    VARCHAR(400) NULL,
  description   TEXT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_book_cat FOREIGN KEY (category_id) REFERENCES book_categories(id) ON DELETE SET NULL,
  INDEX idx_book_title (title),
  INDEX idx_book_author (author)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS book_issues (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  book_id    INT NOT NULL,
  user_id    INT NOT NULL,
  issued_at  DATE NOT NULL,
  due_at     DATE NOT NULL,
  returned_at DATE NULL,
  fine       DECIMAL(10,2) NOT NULL DEFAULT 0,
  fine_paid  TINYINT(1) NOT NULL DEFAULT 0,
  status     ENUM('issued','returned','overdue','lost') NOT NULL DEFAULT 'issued',
  issued_by  INT NULL,
  received_by INT NULL,
  remarks    VARCHAR(255) NULL,
  CONSTRAINT fk_bi_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT fk_bi_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_bi_issuer FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_bi_recv FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_bi_status (status, due_at),
  INDEX idx_bi_user (user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS book_reservations (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  book_id    INT NOT NULL,
  user_id    INT NOT NULL,
  reserved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATE NULL,
  status     ENUM('waiting','ready','fulfilled','cancelled','expired') NOT NULL DEFAULT 'waiting',
  CONSTRAINT fk_br_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT fk_br_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 11. Communication — notices, notifications, messaging, email log
-- A notice is targeted by filling in as many scope columns as needed;
-- NULL means "any". audience narrows it to a role.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS notices (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  title        VARCHAR(190) NOT NULL,
  body         TEXT NOT NULL,
  audience     ENUM('all','students','staff','faculty','guardians','custom') NOT NULL DEFAULT 'all',
  campus_id    INT NULL,
  department_id INT NULL,
  program_id   INT NULL,
  batch_id     INT NULL,
  section_id   INT NULL,
  offering_id  INT NULL,
  priority     ENUM('normal','important','urgent') NOT NULL DEFAULT 'normal',
  attachment_path VARCHAR(400) NULL,
  attachment_name VARCHAR(255) NULL,
  is_pinned    TINYINT(1) NOT NULL DEFAULT 0,
  published_at DATETIME NULL,
  expires_at   DATETIME NULL,
  send_email   TINYINT(1) NOT NULL DEFAULT 0,
  status       ENUM('draft','published','archived') NOT NULL DEFAULT 'published',
  created_by   INT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_not_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_prog FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_batch FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_sec FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE,
  CONSTRAINT fk_not_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_not_pub (status, published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  kind       VARCHAR(60) NOT NULL DEFAULT 'general',
  title      VARCHAR(190) NOT NULL,
  body       VARCHAR(500) NULL,
  link       VARCHAR(255) NULL,
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ntf_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_ntf_user (user_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS message_threads (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  subject    VARCHAR(190) NOT NULL,
  created_by INT NULL,
  last_message_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mt_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS thread_participants (
  thread_id INT NOT NULL,
  user_id   INT NOT NULL,
  last_read_at DATETIME NULL,
  PRIMARY KEY (thread_id, user_id),
  CONSTRAINT fk_tp_thread FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_tp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS messages (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  thread_id  INT NOT NULL,
  sender_id  INT NULL,
  body       TEXT NOT NULL,
  attachment_path VARCHAR(400) NULL,
  attachment_name VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_msg_thread FOREIGN KEY (thread_id) REFERENCES message_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_user FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_msg_thread (thread_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_log (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  to_email    VARCHAR(190) NOT NULL,
  subject     VARCHAR(255) NOT NULL,
  template    VARCHAR(80) NULL,
  status      ENUM('queued','sent','failed') NOT NULL DEFAULT 'queued',
  error       VARCHAR(500) NULL,
  sent_at     DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mail_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 12. Calendar, documents, complaints, internships
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS calendar_events (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  title       VARCHAR(190) NOT NULL,
  description TEXT NULL,
  kind        ENUM('holiday','exam','event','deadline','class','meeting') NOT NULL DEFAULT 'event',
  start_date  DATE NOT NULL,
  end_date    DATE NULL,
  start_time  TIME NULL,
  end_time    TIME NULL,
  campus_id   INT NULL,
  location    VARCHAR(190) NULL,
  is_public   TINYINT(1) NOT NULL DEFAULT 1,
  created_by  INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cal_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_cal_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_cal_date (start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS documents (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  owner_user_id INT NULL,
  student_id  INT NULL,
  staff_id    INT NULL,
  kind        VARCHAR(80) NOT NULL DEFAULT 'other',
  title       VARCHAR(190) NOT NULL,
  serial_no   VARCHAR(80) NULL,
  file_path   VARCHAR(400) NULL,
  file_name   VARCHAR(255) NULL,
  mime_type   VARCHAR(120) NULL,
  file_size   BIGINT NULL,
  issued_at   DATE NULL,
  issued_by   INT NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  notes       VARCHAR(255) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_doc_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_doc_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_doc_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  CONSTRAINT fk_doc_issuer FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS complaints (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NULL,
  category    VARCHAR(80) NOT NULL DEFAULT 'general',
  subject     VARCHAR(190) NOT NULL,
  body        TEXT NOT NULL,
  is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  attachment_path VARCHAR(400) NULL,
  status      ENUM('open','in_progress','resolved','closed','rejected') NOT NULL DEFAULT 'open',
  priority    ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  response    TEXT NULL,
  handled_by  INT NULL,
  handled_at  DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cmp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_cmp_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_cmp_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS internships (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  student_id   INT NOT NULL,
  title        VARCHAR(190) NOT NULL,
  kind         ENUM('internship','project','research','thesis') NOT NULL DEFAULT 'internship',
  organization VARCHAR(190) NULL,
  supervisor_id INT NULL,
  external_supervisor VARCHAR(150) NULL,
  start_date   DATE NULL,
  end_date     DATE NULL,
  description  TEXT NULL,
  report_path  VARCHAR(400) NULL,
  marks        DECIMAL(6,2) NULL,
  status       ENUM('proposed','approved','ongoing','submitted','evaluated','rejected') NOT NULL DEFAULT 'proposed',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_int_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_int_sup FOREIGN KEY (supervisor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 13. Online payments, push, SMS, AI usage (v2)
-- ---------------------------------------------------------------------

-- One row per attempt to pay through a gateway. A payment row is written only
-- after the gateway confirms server-to-server, never on the browser redirect.
CREATE TABLE IF NOT EXISTS payment_intents (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  transaction_uuid VARCHAR(64)  NOT NULL UNIQUE,
  gateway          ENUM('esewa','khalti') NOT NULL,
  invoice_id       INT NOT NULL,
  student_id       INT NOT NULL,
  user_id          INT NULL,
  amount           DECIMAL(12,2) NOT NULL,
  gateway_ref      VARCHAR(190) NULL,
  status           ENUM('initiated','completed','failed','cancelled','expired','amount_mismatch') NOT NULL DEFAULT 'initiated',
  payment_id       INT NULL,
  last_response    JSON NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at     DATETIME NULL,
  CONSTRAINT fk_pi_inv FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_pi_stu FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_pi_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_pi_pay FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL,
  INDEX idx_pi_status (status, created_at),
  INDEX idx_pi_ref (gateway, gateway_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  endpoint    VARCHAR(700) NOT NULL,
  endpoint_hash CHAR(64) NOT NULL UNIQUE,
  p256dh      VARCHAR(255) NOT NULL,
  auth        VARCHAR(255) NOT NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at DATETIME NULL,
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_push_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_log (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  to_phone     VARCHAR(40) NOT NULL,
  message      TEXT NOT NULL,
  provider     VARCHAR(40) NULL,
  template     VARCHAR(80) NULL,
  status       ENUM('sent','failed','skipped') NOT NULL,
  error        VARCHAR(500) NULL,
  provider_ref VARCHAR(190) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sms_created (created_at),
  INDEX idx_sms_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_usage (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id       INT NULL,
  feature       VARCHAR(60) NOT NULL,
  model         VARCHAR(80) NULL,
  input_tokens  INT NULL,
  output_tokens INT NULL,
  status        ENUM('ok','refused','error') NOT NULL DEFAULT 'ok',
  error         VARCHAR(500) NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ai_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_ai_user_day (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- v3: demo requests from the public product page ---------------------------

CREATE TABLE IF NOT EXISTS demo_requests (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  full_name    VARCHAR(150) NOT NULL,
  email        VARCHAR(190) NOT NULL,
  phone        VARCHAR(40)  NULL,
  institution  VARCHAR(200) NOT NULL,
  role_title   VARCHAR(120) NULL,
  student_count VARCHAR(40) NULL,
  message      TEXT NULL,
  status       ENUM('new','contacted','closed') NOT NULL DEFAULT 'new',
  ip           VARCHAR(64)  NULL,
  user_agent   VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_demo_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- v4: ID cards and tap attendance -----------------------------------------

CREATE TABLE IF NOT EXISTS id_cards (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  -- Exactly one of these is set: a card belongs to a student or to a staff
  -- member, and both tap the same readers.
  student_id  INT NULL,
  staff_id    INT NULL,
  serial      VARCHAR(40) NOT NULL UNIQUE,   -- printed on the card, human readable
  uid         CHAR(32)    NOT NULL UNIQUE,   -- random, encoded in the QR
  nfc_uid     VARCHAR(64) NULL UNIQUE,       -- optional physical NFC/RFID serial
  status      ENUM('active','lost','revoked','replaced') NOT NULL DEFAULT 'active',
  issue_no    INT NOT NULL DEFAULT 1,        -- 2nd, 3rd ... replacement of a lost card
  valid_until DATE NULL,
  issued_by   INT NULL,
  issued_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at  DATETIME NULL,
  last_used_at DATETIME NULL,
  CONSTRAINT fk_card_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_card_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  CONSTRAINT fk_card_issuer FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_card_student (student_id, status),
  INDEX idx_card_staff (staff_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance_devices (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  token_hash  CHAR(64) NOT NULL UNIQUE,      -- sha256 of the device token
  room_id     INT NULL,                      -- binds taps to the classes in this room
  campus_id   INT NULL,
  status      ENUM('active','disabled') NOT NULL DEFAULT 'active',
  last_seen_at DATETIME NULL,
  last_seen_ip VARCHAR(64) NULL,
  created_by  INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dev_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
  CONSTRAINT fk_dev_campus FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL,
  CONSTRAINT fk_dev_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every tap is logged, accepted or not: the QR is printed on a card anyone can
-- photograph, so the log is what makes misuse visible.
CREATE TABLE IF NOT EXISTS attendance_checkins (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  card_id     INT NULL,
  student_id  INT NULL,
  staff_id    INT NULL,
  device_id   INT NULL,
  scanned_by  INT NULL,                      -- set when a teacher scans instead
  offering_id INT NULL,
  session_id  INT NULL,
  result      ENUM('present','late','duplicate','no_session','not_enrolled','unknown_card',
                   'inactive_card','device_disabled','checked_in','checked_out') NOT NULL,
  source      ENUM('kiosk','teacher','manual') NOT NULL DEFAULT 'kiosk',
  ip          VARCHAR(64) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chk_card FOREIGN KEY (card_id) REFERENCES id_cards(id) ON DELETE SET NULL,
  CONSTRAINT fk_chk_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
  CONSTRAINT fk_chk_device FOREIGN KEY (device_id) REFERENCES attendance_devices(id) ON DELETE SET NULL,
  CONSTRAINT fk_chk_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE SET NULL,
  INDEX idx_chk_created (created_at),
  INDEX idx_chk_student (student_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
