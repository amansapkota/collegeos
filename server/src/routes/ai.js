'use strict';
const express = require('express');
const fs = require('fs/promises');
const { z } = require('zod');
const db = require('../config/db');
const ai = require('../services/ai');
const settings = require('../services/settings');
const { progressBundle } = require('../services/studentData');
const { can } = require('../middleware/rbac');
const { absPath } = require('../middleware/upload');
const { ApiError, asyncHandler } = require('../utils/http');
const { V } = require('../utils/validate');
const { assertEnrolled, resolveStudent } = require('../utils/scope');

const router = express.Router();

router.get('/status', asyncHandler(async (req, res) => {
  res.json(await ai.status(req));
}));

// --- Context for the assistant ----------------------------------------------

async function institutionName() {
  return settings.get('institution.name', 'the college');
}

// What the assistant knows about the person it is talking to. Facts only,
// drawn from their own records; nothing about anyone else.
async function personContext(req) {
  const lines = [`Name: ${req.user.full_name}`, `Roles: ${req.roles.join(', ')}`];

  if (req.roles.includes('student')) {
    const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
    if (student) {
      const bundle = await progressBundle(student.id);
      const upcoming = await db.query(
        `SELECT a.title, a.due_at, c.code FROM assignments a
           JOIN course_offerings co ON co.id = a.offering_id
           JOIN courses c ON c.id = co.course_id
           JOIN enrollments e ON e.offering_id = co.id AND e.student_id = ? AND e.status = 'enrolled'
          WHERE a.is_published = 1 AND a.due_at >= NOW() ORDER BY a.due_at LIMIT 8`, [student.id],
      );
      lines.push(`Programme: ${bundle.student.program_name || 'n/a'}, term ${bundle.student.current_term}`);
      lines.push(`Courses and attendance: ${bundle.attendance.map((a) => `${a.course} (${a.percent ?? 'no'}% attendance)`).join('; ') || 'none'}`);
      if (bundle.terms.length) {
        const last = bundle.terms[bundle.terms.length - 1];
        lines.push(`Latest GPA: ${last.gpa ?? 'n/a'}, CGPA: ${last.cgpa ?? 'n/a'}`);
      }
      lines.push(`Upcoming assignments: ${upcoming.map((u) => `${u.code} "${u.title}" due ${new Date(u.due_at).toISOString().slice(0, 16).replace('T', ' ')}`).join('; ') || 'none'}`);
    }
  } else if (req.roles.includes('faculty') || req.roles.includes('hod')) {
    const classes = await db.query(
      `SELECT c.code, c.title, sec.name AS section,
              (SELECT COUNT(*) FROM assignment_submissions sub JOIN assignments a ON a.id = sub.assignment_id
                WHERE a.offering_id = co.id AND sub.status = 'submitted') AS to_grade
         FROM course_offerings co JOIN courses c ON c.id = co.course_id
         LEFT JOIN sections sec ON sec.id = co.section_id
         JOIN terms t ON t.id = co.term_id AND t.is_current = 1
        WHERE co.faculty_id = ?`, [req.user.id],
    );
    lines.push(`Classes taught this term: ${classes.map((c) => `${c.code} ${c.title}${c.section ? ` (section ${c.section})` : ''}, ${c.to_grade} submissions to grade`).join('; ') || 'none'}`);
  }
  return lines.join('\n');
}

function systemPrompt(name, isStudent) {
  // Stable across a conversation (the person's facts go in the first user
  // turn instead) so the prefix caches.
  return [
    `You are Astra, the academic assistant inside the college portal of ${name}.`,
    'You help students, teachers and staff with coursework, study planning, explaining concepts, drafting notices and lesson material, and questions about their own records shown to you.',
    'Only state facts about a person\'s records that appear in the context you are given; if something is not there, say you cannot see it and point them to the relevant portal page.',
    isStudent
      ? 'When a student asks for help with graded work, teach: explain the concepts, give worked examples on similar problems and review their attempts, rather than producing a finished submission for them to hand in.'
      : 'For teachers, be practical: lesson plans, rubrics, question ideas and clear explanations they can adapt.',
    'Answer in the language the person writes in (English or Nepali). Use short paragraphs and lists where they help; format mathematics clearly.',
  ].join('\n');
}

const ChatBody = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().min(1).max(12000),
  })).min(1).max(40),
  material_id: z.number().int().positive().optional(),
});

// POST /api/ai/chat  (Server-Sent Events)
router.post('/chat', can('ai.use'), asyncHandler(async (req, res) => {
  const parsed = ChatBody.safeParse({
    ...req.body,
    material_id: req.body.material_id ? Number(req.body.material_id) : undefined,
  });
  if (!parsed.success) throw ApiError.unprocessable('The conversation could not be read. Start a new chat.');
  const { messages, material_id: materialId } = parsed.data;

  // Strict alternation, starting and ending with the person - the API requires
  // it, and a client that sends anything else gets a clear 422 instead.
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i].role !== (i % 2 === 0 ? 'user' : 'assistant')) {
      throw ApiError.unprocessable('Messages must alternate between you and the assistant.');
    }
  }
  if (messages[messages.length - 1].role !== 'user') throw ApiError.unprocessable('The last message must be a question.');

  const context = `About the person you are helping (from the portal):\n${await personContext(req)}`;
  const firstContent = [{ type: 'text', text: context }];

  if (materialId) {
    const material = await db.one(
      `SELECT m.*, c.code, c.title AS course_title FROM course_materials m
         JOIN course_offerings co ON co.id = m.offering_id JOIN courses c ON c.id = co.course_id
        WHERE m.id = ?`, [materialId],
    );
    if (!material) throw ApiError.notFound('Material not found');
    if (req.roles.includes('student')) {
      await assertEnrolled(req, material.offering_id);
      if (!material.is_published) throw ApiError.forbidden('That material is not published');
    } else if (!req.isSuper && !req.permissions.includes('materials.view')) {
      throw ApiError.forbidden('You cannot open that material');
    }
    if (!material.file_path) throw ApiError.unprocessable('This material is a link, not a file the AI can read.');

    const buffer = await fs.readFile(absPath(material.file_path)).catch(() => null);
    if (!buffer) throw ApiError.notFound('The file for this material is missing');

    // The document goes first in the conversation and never moves, so every
    // follow-up question reuses the cached read of it.
    firstContent.unshift(ai.documentBlock({
      buffer, mimeType: material.mime_type, title: `${material.code}: ${material.title}`,
    }));
    firstContent.push({ type: 'text', text: `The attached document is the course material "${material.title}" from ${material.code} ${material.course_title}. Base answers about it on the document and say so when something is not covered there.` });
  }

  const apiMessages = messages.map((m, i) => (i === 0
    ? { role: 'user', content: [...firstContent, { type: 'text', text: m.content }] }
    : { role: m.role, content: m.content }));

  await ai.streamChat(req, res, materialId ? 'material_qa' : 'assistant', {
    system: systemPrompt(await institutionName(), req.roles.includes('student')),
    messages: apiMessages,
  });
}));

// --- Question generation ---------------------------------------------------

const GeneratedQuestions = z.object({
  questions: z.array(z.object({
    question_text: z.string(),
    kind: z.enum(['mcq', 'multi', 'truefalse', 'short', 'long']),
    options: z.array(z.string()),
    correct: z.array(z.number().int()),
    answer_text: z.string(),
    marks: z.number(),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    topic: z.string(),
    explanation: z.string(),
  })),
});

router.post('/questions/generate', can('questions.manage'), asyncHandler(async (req, res) => {
  const count = V.int(req.body.count, { field: 'Number of questions', min: 1, max: 25 }) ?? 10;
  const topic = V.str(req.body.topic, { field: 'Topic', max: 500 });
  const difficulty = V.enum_(req.body.difficulty, ['easy', 'medium', 'hard', 'mixed'], { field: 'Difficulty', fallback: 'mixed' });
  const kinds = (Array.isArray(req.body.kinds) ? req.body.kinds : ['mcq'])
    .filter((k) => ['mcq', 'multi', 'truefalse', 'short', 'long'].includes(k));
  if (!kinds.length) throw ApiError.unprocessable('Choose at least one question type');

  const courseId = V.int(req.body.course_id, { field: 'Course' });
  const materialId = V.int(req.body.material_id, { field: 'Material' });
  if (!topic && !materialId) throw ApiError.unprocessable('Give a topic, or choose a material to generate from');

  const course = courseId ? await db.one('SELECT code, title, description FROM courses WHERE id = ?', [courseId]) : null;
  const content = [];

  if (materialId) {
    const material = await db.one('SELECT * FROM course_materials WHERE id = ?', [materialId]);
    if (!material || !material.file_path) throw ApiError.unprocessable('Choose a material that has an uploaded file');
    const buffer = await fs.readFile(absPath(material.file_path)).catch(() => null);
    if (!buffer) throw ApiError.notFound('The file for this material is missing');
    content.push(ai.documentBlock({ buffer, mimeType: material.mime_type, title: material.title }));
  }

  content.push({
    type: 'text',
    text: [
      `Write ${count} exam questions${course ? ` for the course ${course.code} ${course.title}` : ''}.`,
      topic ? `Topic: ${topic}` : 'Base every question on the attached material.',
      `Question types to use: ${kinds.join(', ')}. Difficulty: ${difficulty}.`,
      'Field rules: for mcq give 4 options and exactly one correct index; for multi give 4-5 options and two or more correct indexes; for truefalse use options ["True","False"]; correct holds zero-based indexes into options.',
      'For short and long questions leave options and correct empty and put a model answer in answer_text. For objective questions answer_text may be empty.',
      'marks: 1 for mcq/truefalse, 2 for multi, 2-5 for short, 5-10 for long. explanation: one or two sentences on why the answer is right.',
      'Questions must be unambiguous, test understanding rather than trivia, and not repeat each other.',
    ].join('\n'),
  });

  const output = await ai.structured(req, 'question_generation', {
    system: 'You are an experienced university examiner who writes clear, fair and well-calibrated assessment questions.',
    content,
    schema: GeneratedQuestions,
  });

  // The model's output is checked against the same rules the question bank
  // enforces, so nothing invalid reaches the preview.
  const clean = output.questions.map((q) => {
    const objective = ['mcq', 'multi', 'truefalse'].includes(q.kind);
    const options = q.kind === 'truefalse' ? ['True', 'False'] : q.options;
    const correct = q.correct.filter((i) => i >= 0 && i < options.length);
    const valid = !objective || (options.length >= 2 && correct.length >= 1 && (q.kind === 'multi' || correct.length === 1));
    return {
      ...q,
      course_id: courseId || null,
      options: objective ? options : null,
      correct: objective ? correct : null,
      answer_text: q.answer_text || null,
      valid,
    };
  });

  res.json({ questions: clean });
}));

// --- Student insight --------------------------------------------------------

const Insight = z.object({
  summary: z.string(),
  risk_level: z.enum(['low', 'medium', 'high']),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  recommendations: z.array(z.string()),
});

router.post('/insights/student', can('ai.use'), asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.body.student_id);
  // Staff may only analyse students they can already see.
  if (!req.roles.includes('student') && !req.roles.includes('guardian')
      && !req.isSuper && !req.permissions.includes('students.view')) {
    throw ApiError.forbidden('You cannot view this student');
  }

  const bundle = await progressBundle(student.id);
  const audience = req.roles.includes('student') ? 'the student themself (address them as "you")'
    : req.roles.includes('guardian') ? 'the student\'s parent or guardian' : 'the student\'s teacher or adviser';

  const insight = await ai.structured(req, 'student_insight', {
    schema: Insight,
    system: 'You are an academic adviser. You read a student\'s records and give an honest, specific, encouraging assessment. Use only the numbers provided; never invent marks, courses or events.',
    content: [{
      type: 'text',
      text: `Write for ${audience}.\n\nRecords (JSON):\n${JSON.stringify(bundle)}\n\nsummary: 2-3 sentences. strengths, concerns, recommendations: 2-5 short, concrete items each, citing the course or figure they refer to. risk_level: high if attendance is under 60% anywhere, a course is failed, or many assignments are missed; medium for weaker signals; low otherwise. If there is little data, say so in the summary and keep lists short.`,
    }],
  });

  res.json({ insight, data: bundle });
}));

// --- Report narrative -------------------------------------------------------

const ReportSummary = z.object({
  headline: z.string(),
  highlights: z.array(z.string()),
  risks: z.array(z.string()),
  actions: z.array(z.string()),
});

router.post('/reports/summary', can('reports.view'), asyncHandler(async (req, res) => {
  const [counts, finance, attendance, results, defaulters] = await Promise.all([
    db.one(`SELECT (SELECT COUNT(*) FROM students WHERE status='active') AS students,
                   (SELECT COUNT(*) FROM staff WHERE status='active') AS staff,
                   (SELECT COUNT(*) FROM course_offerings co JOIN terms t ON t.id = co.term_id AND t.is_current = 1) AS classes_this_term`),
    db.one(`SELECT COALESCE(SUM(total),0) AS billed, COALESCE(SUM(paid),0) AS collected, COALESCE(SUM(balance),0) AS outstanding,
                   SUM(status='overdue') AS overdue_invoices
              FROM invoices WHERE status NOT IN ('draft','cancelled')`),
    db.query(`SELECT c.code, c.title, COUNT(ar.id) AS records,
                     ROUND(100*SUM(ar.status IN ('present','late'))/NULLIF(COUNT(ar.id),0),1) AS percent
                FROM attendance_records ar JOIN attendance_sessions s ON s.id = ar.session_id
                JOIN course_offerings co ON co.id = s.offering_id JOIN courses c ON c.id = co.course_id
               GROUP BY c.id, c.code, c.title ORDER BY percent LIMIT 10`),
    db.query(`SELECT t.name AS term, COUNT(tr.id) AS students, ROUND(AVG(tr.gpa),2) AS avg_gpa,
                     SUM(tr.gpa < 1.6) AS below_pass
                FROM term_results tr JOIN terms t ON t.id = tr.term_id GROUP BY t.id, t.name ORDER BY t.start_date DESC LIMIT 4`),
    db.one(`SELECT COUNT(DISTINCT student_id) AS students FROM invoices WHERE balance > 0 AND status IN ('unpaid','partial','overdue')`),
  ]);

  const summary = await ai.structured(req, 'report_summary', {
    schema: ReportSummary,
    system: 'You are an analyst writing a brief management summary for a college principal. Use only the figures provided; amounts are in NPR.',
    content: [{
      type: 'text',
      text: `Institution figures (JSON):\n${JSON.stringify({ counts, finance, attendance_lowest_courses: attendance, results_by_term: results, students_with_dues: defaulters.students })}\n\nheadline: one sentence. highlights, risks, actions: 2-5 concrete items each, quoting the figure behind them. If data is sparse, say what is missing rather than speculating.`,
    }],
  });

  res.json({ summary });
}));

module.exports = router;
