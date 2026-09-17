'use strict';
// The question bank and online quizzes. Objective questions are marked the
// moment a student submits; written answers wait for a teacher.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { assertCanTeach, assertEnrolled } = require('../utils/scope');
const notify = require('../services/notify');

const router = express.Router();
const AUTO_KINDS = ['mcq', 'multi', 'truefalse'];

const parseJson = (value, fallback) => {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (e) { return fallback; }
};

// =========================================================================
// Question bank
// =========================================================================

router.get('/questions', can('questions.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.course_id) { where.push('q.course_id = ?'); params.push(req.query.course_id); }
  if (req.query.kind) { where.push('q.kind = ?'); params.push(req.query.kind); }
  if (req.query.difficulty) { where.push('q.difficulty = ?'); params.push(req.query.difficulty); }
  if (req.query.topic) { where.push('q.topic = ?'); params.push(req.query.topic); }
  if (req.query.q) { where.push('q.question_text LIKE ?'); params.push(`%${req.query.q}%`); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT q.*, c.code AS course_code, c.title AS course_title, u.full_name AS created_by_name
       FROM questions q
       LEFT JOIN courses c ON c.id = q.course_id
       LEFT JOIN users u ON u.id = q.created_by
       ${whereSql} ORDER BY q.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM questions q${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

function parseQuestion(b, req, isUpdate) {
  const kind = V.enum_(b.kind, ['mcq', 'multi', 'truefalse', 'short', 'long'],
    { field: 'Question type', required: !isUpdate, fallback: undefined });

  const fields = {
    course_id: V.int(b.course_id, { field: 'Course' }),
    question_text: V.str(b.question_text, { field: 'Question', required: !isUpdate }),
    kind,
    marks: V.num(b.marks, { field: 'Marks', min: 0, max: 100 }),
    difficulty: V.enum_(b.difficulty, ['easy', 'medium', 'hard'], { field: 'Difficulty', fallback: undefined }),
    topic: V.str(b.topic, { field: 'Topic', max: 150 }),
    explanation: V.str(b.explanation, { field: 'Explanation' }),
    answer_text: V.str(b.answer_text, { field: 'Model answer' }),
  };

  if (b.options !== undefined || b.correct !== undefined) {
    const options = parseJson(b.options, null);
    const correct = parseJson(b.correct, null);

    if (kind && AUTO_KINDS.includes(kind)) {
      if (!Array.isArray(options) || options.length < 2) {
        throw ApiError.unprocessable('Give at least two answer options');
      }
      if (!Array.isArray(correct) || !correct.length) {
        throw ApiError.unprocessable('Mark which option is correct');
      }
      const bad = correct.find((i) => !Number.isInteger(i) || i < 0 || i >= options.length);
      if (bad !== undefined) throw ApiError.unprocessable('The correct answer does not match the options given');
      if (kind !== 'multi' && correct.length > 1) {
        throw ApiError.unprocessable('Only a multiple-answer question can have more than one correct option');
      }
    }
    fields.options = options ? JSON.stringify(options) : null;
    fields.correct = correct ? JSON.stringify(correct) : null;
  }

  return fields;
}

router.post('/questions', can('questions.manage'), asyncHandler(async (req, res) => {
  const fields = parseQuestion(req.body, req, false);
  fields.created_by = req.user.id;
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  const result = await db.exec(
    `INSERT INTO questions (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => fields[k]),
  );
  await audit(req, 'question.create', 'question', result.insertId);
  res.status(201).json(await db.one('SELECT * FROM questions WHERE id = ?', [result.insertId]));
}));

router.put('/questions/:id', can('questions.manage'), asyncHandler(async (req, res) => {
  const upd = buildUpdate('questions', parseQuestion(req.body, req, true), { id: req.params.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');
  const result = await db.exec(upd.sql, upd.params);
  if (!result.affectedRows) throw ApiError.notFound('Question not found');
  res.json(await db.one('SELECT * FROM questions WHERE id = ?', [req.params.id]));
}));

router.delete('/questions/:id', can('questions.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM questions WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Question not found');
  res.json({ ok: true });
}));

// Bulk import, so a teacher can paste a whole paper in one go.
router.post('/questions/import', can('questions.manage'), asyncHandler(async (req, res) => {
  const items = Array.isArray(req.body.questions) ? req.body.questions : null;
  if (!items || !items.length) throw ApiError.unprocessable('No questions were sent');
  if (items.length > 500) throw ApiError.unprocessable('Import at most 500 questions at a time');

  let created = 0;
  const failures = [];
  for (let i = 0; i < items.length; i += 1) {
    try {
      const fields = parseQuestion(items[i], req, false);
      fields.created_by = req.user.id;
      const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
      await db.exec(
        `INSERT INTO questions (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
        keys.map((k) => fields[k]),
      );
      created += 1;
    } catch (err) {
      failures.push({ index: i, error: err.message });
    }
  }
  await audit(req, 'question.import', 'question', null, { created, failed: failures.length });
  res.json({ ok: true, created, failed: failures.length, failures: failures.slice(0, 20) });
}));

// =========================================================================
// Quizzes
// =========================================================================

router.get('/', can('quizzes.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  let studentId = null;

  if (req.roles.includes('student')) {
    const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
    if (!student) throw ApiError.forbidden('No student record is linked to your account');
    studentId = Number(student.id);
    where.push(`qz.offering_id IN (SELECT e.offering_id FROM enrollments e
      WHERE e.student_id = ? AND e.status = 'enrolled')`);
    params.push(studentId);
    where.push('qz.is_published = 1');
  }
  if (req.query.offering_id) { where.push('qz.offering_id = ?'); params.push(req.query.offering_id); }
  if (req.query.mine === 'true' && !studentId) { where.push('co.faculty_id = ?'); params.push(req.user.id); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const extra = studentId
    ? `, (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = qz.id AND qa.student_id = ${studentId}) AS my_attempts,
       (SELECT MAX(qa.score) FROM quiz_attempts qa
         WHERE qa.quiz_id = qz.id AND qa.student_id = ${studentId} AND qa.status <> 'in_progress') AS my_best_score`
    : `, (SELECT COUNT(DISTINCT qa.student_id) FROM quiz_attempts qa WHERE qa.quiz_id = qz.id) AS attempt_count`;

  const rows = await db.query(
    `SELECT qz.*, c.code AS course_code, c.title AS course_title,
            (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = qz.id) AS question_count${extra}
       FROM quizzes qz
       JOIN course_offerings co ON co.id = qz.offering_id
       JOIN courses c ON c.id = co.course_id
       ${whereSql} ORDER BY qz.opens_at IS NULL, qz.opens_at DESC, qz.id DESC
       LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(
    `SELECT COUNT(*) AS total FROM quizzes qz JOIN course_offerings co ON co.id = qz.offering_id${whereSql}`,
    params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/', can('quizzes.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const offeringId = V.int(b.offering_id, { field: 'Class', required: true });
  await assertCanTeach(req, offeringId);

  const opens = V.datetime(b.opens_at, { field: 'Opens at' });
  const closes = V.datetime(b.closes_at, { field: 'Closes at' });
  if (opens && closes && closes <= opens) throw ApiError.unprocessable('The closing time must be after the opening time');

  const result = await db.exec(
    `INSERT INTO quizzes
      (offering_id, title, description, duration_min, pass_marks, opens_at, closes_at,
       attempts_allowed, shuffle_questions, show_results, is_published, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [offeringId,
      V.str(b.title, { field: 'Title', required: true, max: 190 }),
      V.str(b.description, { field: 'Description' }),
      V.int(b.duration_min, { field: 'Duration', min: 1, max: 600 }) ?? 30,
      V.num(b.pass_marks, { field: 'Pass marks', min: 0 }),
      opens, closes,
      V.int(b.attempts_allowed, { field: 'Attempts allowed', min: 1, max: 20 }) ?? 1,
      V.bool(b.shuffle_questions, { field: 'Shuffle' }) ?? 1,
      V.enum_(b.show_results, ['never', 'after_submit', 'after_close'], { field: 'Show results', fallback: 'after_close' }),
      V.bool(b.is_published, { field: 'Published' }) ?? 0,
      req.user.id],
  );
  await audit(req, 'quiz.create', 'quiz', result.insertId, { offeringId });
  res.status(201).json(await db.one('SELECT * FROM quizzes WHERE id = ?', [result.insertId]));
}));

router.get('/:id', can('quizzes.view'), asyncHandler(async (req, res) => {
  const quiz = await db.one(
    `SELECT qz.*, c.code AS course_code, c.title AS course_title
       FROM quizzes qz JOIN course_offerings co ON co.id = qz.offering_id
       JOIN courses c ON c.id = co.course_id WHERE qz.id = ?`, [req.params.id],
  );
  if (!quiz) throw ApiError.notFound('Quiz not found');
  await assertEnrolled(req, quiz.offering_id);

  // A student must never receive the answer key, so they get the question
  // list without `correct` and only once the quiz is open to them.
  if (req.roles.includes('student')) {
    const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
    const attempts = await db.query(
      'SELECT id, attempt_no, started_at, submitted_at, score, status FROM quiz_attempts WHERE quiz_id = ? AND student_id = ? ORDER BY attempt_no',
      [quiz.id, student.id],
    );
    return res.json({ ...quiz, attempts, questionCount: (await db.one(
      'SELECT COUNT(*) AS n FROM quiz_questions WHERE quiz_id = ?', [quiz.id],
    )).n });
  }

  const questions = await db.query(
    `SELECT qq.id AS quiz_question_id, qq.marks, qq.sort_order, q.*
       FROM quiz_questions qq JOIN questions q ON q.id = qq.question_id
      WHERE qq.quiz_id = ? ORDER BY qq.sort_order, qq.id`, [quiz.id],
  );
  const attempts = await db.query(
    `SELECT qa.*, s.admission_no, s.roll_no, u.full_name
       FROM quiz_attempts qa JOIN students s ON s.id = qa.student_id JOIN users u ON u.id = s.user_id
      WHERE qa.quiz_id = ? ORDER BY qa.started_at DESC`, [quiz.id],
  );
  return res.json({ ...quiz, questions, attempts });
}));

router.put('/:id', can('quizzes.manage'), asyncHandler(async (req, res) => {
  const quiz = await db.one('SELECT * FROM quizzes WHERE id = ?', [req.params.id]);
  if (!quiz) throw ApiError.notFound('Quiz not found');
  await assertCanTeach(req, quiz.offering_id);

  const upd = buildUpdate('quizzes', {
    title: V.str(req.body.title, { field: 'Title', max: 190 }),
    description: V.str(req.body.description, { field: 'Description' }),
    duration_min: V.int(req.body.duration_min, { field: 'Duration', min: 1, max: 600 }),
    pass_marks: V.num(req.body.pass_marks, { field: 'Pass marks', min: 0 }),
    opens_at: V.datetime(req.body.opens_at, { field: 'Opens at' }),
    closes_at: V.datetime(req.body.closes_at, { field: 'Closes at' }),
    attempts_allowed: V.int(req.body.attempts_allowed, { field: 'Attempts allowed', min: 1, max: 20 }),
    shuffle_questions: V.bool(req.body.shuffle_questions, { field: 'Shuffle' }),
    show_results: V.enum_(req.body.show_results, ['never', 'after_submit', 'after_close'], { field: 'Show results' }),
    is_published: V.bool(req.body.is_published, { field: 'Published' }),
  }, { id: quiz.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');

  await db.exec(upd.sql, upd.params);

  const updated = await db.one('SELECT * FROM quizzes WHERE id = ?', [quiz.id]);
  if (!quiz.is_published && updated.is_published) {
    const ids = await notify.audienceUserIds({ audience: 'students', offering_id: quiz.offering_id });
    notify.push(ids, { kind: 'quiz', title: 'New quiz available', body: updated.title, link: `/quizzes/${quiz.id}` })
      .catch(() => {});
  }
  res.json(updated);
}));

router.delete('/:id', can('quizzes.manage'), asyncHandler(async (req, res) => {
  const quiz = await db.one('SELECT * FROM quizzes WHERE id = ?', [req.params.id]);
  if (!quiz) throw ApiError.notFound('Quiz not found');
  await assertCanTeach(req, quiz.offering_id);
  await db.exec('DELETE FROM quizzes WHERE id = ?', [quiz.id]);
  await audit(req, 'quiz.delete', 'quiz', quiz.id);
  res.json({ ok: true });
}));

// Sets the whole question list at once, and keeps total_marks in step.
router.put('/:id/questions', can('quizzes.manage'), asyncHandler(async (req, res) => {
  const quiz = await db.one('SELECT * FROM quizzes WHERE id = ?', [req.params.id]);
  if (!quiz) throw ApiError.notFound('Quiz not found');
  await assertCanTeach(req, quiz.offering_id);

  const items = Array.isArray(req.body.questions) ? req.body.questions : null;
  if (!items) throw ApiError.unprocessable('Send the list of questions');

  const taken = await db.one('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ?', [quiz.id]);
  if (Number(taken.n) > 0) {
    throw ApiError.conflict('Students have already attempted this quiz, so its questions can no longer be changed');
  }

  const total = await db.tx(async (t) => {
    await t.exec('DELETE FROM quiz_questions WHERE quiz_id = ?', [quiz.id]);
    let sum = 0;
    for (let i = 0; i < items.length; i += 1) {
      const questionId = V.int(items[i].question_id, { field: 'Question', required: true });
      const marks = V.num(items[i].marks, { field: 'Marks', min: 0, max: 100 }) ?? 1;
      await t.exec(
        'INSERT INTO quiz_questions (quiz_id, question_id, marks, sort_order) VALUES (?,?,?,?)',
        [quiz.id, questionId, marks, i],
      );
      sum += marks;
    }
    await t.exec('UPDATE quizzes SET total_marks = ? WHERE id = ?', [sum, quiz.id]);
    return sum;
  });

  await audit(req, 'quiz.questions_set', 'quiz', quiz.id, { count: items.length, total });
  res.json({ ok: true, questions: items.length, total_marks: total });
}));

// --- Taking a quiz ---------------------------------------------------------

router.post('/:id/start', can('quizzes.attempt'), asyncHandler(async (req, res) => {
  const quiz = await db.one('SELECT * FROM quizzes WHERE id = ?', [req.params.id]);
  if (!quiz) throw ApiError.notFound('Quiz not found');
  if (!quiz.is_published) throw ApiError.forbidden('This quiz is not open yet');

  const student = await assertEnrolled(req, quiz.offering_id);
  if (!student) throw ApiError.forbidden('Only students can attempt a quiz');

  const now = new Date();
  if (quiz.opens_at && now < new Date(quiz.opens_at)) throw ApiError.forbidden('This quiz has not opened yet');
  if (quiz.closes_at && now > new Date(quiz.closes_at)) throw ApiError.forbidden('This quiz has closed');

  const prior = await db.query(
    'SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ? ORDER BY attempt_no DESC',
    [quiz.id, student.id],
  );

  // Resume rather than start again if one is still running - a refresh or a
  // dropped connection must not burn an attempt.
  const live = prior.find((a) => a.status === 'in_progress');
  if (live) {
    const deadline = new Date(new Date(live.started_at).getTime() + quiz.duration_min * 60000);
    if (now < deadline) {
      const questions = await loadAttemptQuestions(quiz, live.id);
      return res.json({ attempt: live, deadline, questions, resumed: true });
    }
    await autoSubmit(live.id, quiz);
    throw ApiError.conflict('Your previous attempt ran out of time and has been submitted');
  }

  if (prior.length >= quiz.attempts_allowed) {
    throw ApiError.forbidden(`You have used all ${quiz.attempts_allowed} attempt(s) for this quiz`);
  }

  const attemptNo = prior.length + 1;
  const result = await db.exec(
    `INSERT INTO quiz_attempts (quiz_id, student_id, attempt_no, started_at, status, ip)
     VALUES (?,?,?,NOW(),'in_progress',?)`,
    [quiz.id, student.id, attemptNo,
      (req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64)],
  );

  const attempt = await db.one('SELECT * FROM quiz_attempts WHERE id = ?', [result.insertId]);
  const questions = await loadAttemptQuestions(quiz, attempt.id);
  return res.status(201).json({
    attempt,
    deadline: new Date(new Date(attempt.started_at).getTime() + quiz.duration_min * 60000),
    questions,
  });
}));

// The question list a candidate sees: no `correct`, no `explanation`, and in a
// per-attempt order when shuffling is on.
async function loadAttemptQuestions(quiz, attemptId) {
  const rows = await db.query(
    `SELECT qq.id AS quiz_question_id, qq.marks, qq.sort_order,
            q.id AS question_id, q.question_text, q.kind, q.options
       FROM quiz_questions qq JOIN questions q ON q.id = qq.question_id
      WHERE qq.quiz_id = ? ORDER BY qq.sort_order, qq.id`, [quiz.id],
  );
  if (!quiz.shuffle_questions) return rows;

  // Seeded by attempt id so a resume shows the same order as the first load.
  let seed = attemptId * 2654435761;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const shuffled = [...rows];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// Marks every objective answer and writes the score. Written answers are left
// for a teacher and keep the attempt in `submitted` until they are marked.
async function gradeAttempt(attemptId, quiz) {
  const answers = await db.query(
    `SELECT qa.id, qa.answer, qa.answer_text, qq.marks, q.kind, q.correct
       FROM quiz_answers qa
       JOIN quiz_questions qq ON qq.id = qa.quiz_question_id
       JOIN questions q ON q.id = qq.question_id
      WHERE qa.attempt_id = ?`, [attemptId],
  );

  let auto = 0;
  let needsManual = false;
  for (const a of answers) {
    if (!AUTO_KINDS.includes(a.kind)) { needsManual = true; continue; }

    const given = (parseJson(a.answer, []) || []).map(Number).sort();
    const correct = (parseJson(a.correct, []) || []).map(Number).sort();
    const isCorrect = given.length === correct.length && given.every((v, i) => v === correct[i]);
    const awarded = isCorrect ? Number(a.marks) : 0;
    auto += awarded;

    await db.exec('UPDATE quiz_answers SET is_correct = ?, marks_awarded = ? WHERE id = ?',
      [isCorrect ? 1 : 0, awarded, a.id]);
  }

  await db.exec(
    'UPDATE quiz_attempts SET auto_score = ?, score = ?, status = ?, submitted_at = COALESCE(submitted_at, NOW()) WHERE id = ?',
    [auto, auto, needsManual ? 'submitted' : 'graded', attemptId],
  );
  return { auto, needsManual };
}

async function autoSubmit(attemptId, quiz) {
  await db.exec("UPDATE quiz_attempts SET status = 'submitted', submitted_at = NOW() WHERE id = ?", [attemptId]);
  return gradeAttempt(attemptId, quiz);
}

// Saves answers as the candidate goes, so a lost connection does not lose work.
router.post('/attempts/:attemptId/answer', can('quizzes.attempt'), asyncHandler(async (req, res) => {
  const attempt = await db.one(
    `SELECT qa.*, qz.duration_min, qz.closes_at, s.user_id
       FROM quiz_attempts qa JOIN quizzes qz ON qz.id = qa.quiz_id
       JOIN students s ON s.id = qa.student_id WHERE qa.id = ?`, [req.params.attemptId],
  );
  if (!attempt) throw ApiError.notFound('Attempt not found');
  if (attempt.user_id !== req.user.id) throw ApiError.forbidden('This is not your attempt');
  if (attempt.status !== 'in_progress') throw ApiError.conflict('This attempt has already been submitted');

  const deadline = new Date(new Date(attempt.started_at).getTime() + attempt.duration_min * 60000);
  if (new Date() > deadline) throw ApiError.conflict('Time is up for this attempt');

  const quizQuestionId = V.int(req.body.quiz_question_id, { field: 'Question', required: true });
  const belongs = await db.one('SELECT id FROM quiz_questions WHERE id = ? AND quiz_id = ?',
    [quizQuestionId, attempt.quiz_id]);
  if (!belongs) throw ApiError.unprocessable('That question is not part of this quiz');

  const answer = req.body.answer !== undefined ? JSON.stringify(parseJson(req.body.answer, [])) : null;
  await db.exec(
    `INSERT INTO quiz_answers (attempt_id, quiz_question_id, answer, answer_text) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE answer = VALUES(answer), answer_text = VALUES(answer_text)`,
    [attempt.id, quizQuestionId, answer, V.str(req.body.answer_text, { field: 'Answer' })],
  );
  res.json({ ok: true });
}));

router.post('/attempts/:attemptId/submit', can('quizzes.attempt'), asyncHandler(async (req, res) => {
  const attempt = await db.one(
    `SELECT qa.*, s.user_id FROM quiz_attempts qa JOIN students s ON s.id = qa.student_id WHERE qa.id = ?`,
    [req.params.attemptId],
  );
  if (!attempt) throw ApiError.notFound('Attempt not found');
  if (attempt.user_id !== req.user.id) throw ApiError.forbidden('This is not your attempt');
  if (attempt.status !== 'in_progress') throw ApiError.conflict('This attempt has already been submitted');

  const quiz = await db.one('SELECT * FROM quizzes WHERE id = ?', [attempt.quiz_id]);
  await db.exec("UPDATE quiz_attempts SET status = 'submitted', submitted_at = NOW() WHERE id = ?", [attempt.id]);
  const graded = await gradeAttempt(attempt.id, quiz);

  const final = await db.one('SELECT * FROM quiz_attempts WHERE id = ?', [attempt.id]);
  const reveal = quiz.show_results === 'after_submit'
    || (quiz.show_results === 'after_close' && quiz.closes_at && new Date() > new Date(quiz.closes_at));

  res.json({
    ok: true,
    attempt: reveal ? final : { ...final, score: null, auto_score: null },
    resultsAvailable: reveal,
    awaitingManualMarking: graded.needsManual,
  });
}));

router.get('/attempts/:attemptId', can('quizzes.view'), asyncHandler(async (req, res) => {
  const attempt = await db.one(
    `SELECT qa.*, qz.title, qz.total_marks, qz.show_results, qz.closes_at, qz.offering_id,
            s.user_id, s.admission_no, u.full_name
       FROM quiz_attempts qa
       JOIN quizzes qz ON qz.id = qa.quiz_id
       JOIN students s ON s.id = qa.student_id
       JOIN users u ON u.id = s.user_id
      WHERE qa.id = ?`, [req.params.attemptId],
  );
  if (!attempt) throw ApiError.notFound('Attempt not found');

  const isOwner = attempt.user_id === req.user.id;
  if (!isOwner) await assertCanTeach(req, attempt.offering_id);

  const reveal = !isOwner
    || attempt.show_results === 'after_submit'
    || (attempt.show_results === 'after_close' && attempt.closes_at && new Date() > new Date(attempt.closes_at));
  if (isOwner && !reveal) {
    return res.json({ attempt: { ...attempt, score: null, auto_score: null }, answers: [], resultsAvailable: false });
  }

  const answers = await db.query(
    `SELECT qa.*, q.question_text, q.kind, q.options, q.correct, q.explanation, qq.marks AS max_marks
       FROM quiz_answers qa
       JOIN quiz_questions qq ON qq.id = qa.quiz_question_id
       JOIN questions q ON q.id = qq.question_id
      WHERE qa.attempt_id = ? ORDER BY qq.sort_order`, [attempt.id],
  );
  return res.json({ attempt, answers, resultsAvailable: true });
}));

// Marking a written answer by hand, which then finalises the attempt score.
router.put('/answers/:answerId/mark', can('quizzes.manage'), asyncHandler(async (req, res) => {
  const answer = await db.one(
    `SELECT qa.*, qq.marks AS max_marks, qz.id AS quiz_id, qz.offering_id
       FROM quiz_answers qa
       JOIN quiz_questions qq ON qq.id = qa.quiz_question_id
       JOIN quizzes qz ON qz.id = qq.quiz_id
      WHERE qa.id = ?`, [req.params.answerId],
  );
  if (!answer) throw ApiError.notFound('Answer not found');
  await assertCanTeach(req, answer.offering_id);

  const marks = V.num(req.body.marks_awarded, { field: 'Marks', required: true, min: 0 });
  if (marks > Number(answer.max_marks)) {
    throw ApiError.unprocessable(`Marks cannot be more than ${answer.max_marks}`);
  }

  await db.exec('UPDATE quiz_answers SET marks_awarded = ?, feedback = ?, is_correct = ? WHERE id = ?',
    [marks, V.str(req.body.feedback, { field: 'Feedback', max: 255 }), marks > 0 ? 1 : 0, answer.id]);

  const sum = await db.one(
    'SELECT COALESCE(SUM(marks_awarded),0) AS total, COUNT(*) AS n, SUM(marks_awarded IS NULL) AS pending FROM quiz_answers WHERE attempt_id = ?',
    [answer.attempt_id],
  );
  await db.exec(
    'UPDATE quiz_attempts SET score = ?, status = ? WHERE id = ?',
    [sum.total, Number(sum.pending) > 0 ? 'submitted' : 'graded', answer.attempt_id],
  );

  await audit(req, 'quiz.answer_marked', 'quiz_answer', answer.id, { marks });
  res.json({ ok: true, attemptScore: Number(sum.total), pending: Number(sum.pending) });
}));

module.exports = router;
