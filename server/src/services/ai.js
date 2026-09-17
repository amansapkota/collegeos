'use strict';
// Claude-powered features: the assistant, question generation, student
// insights and report summaries. One client, one place that enforces
// configuration, the per-user daily limit, usage logging and error mapping.
const Anthropic = require('@anthropic-ai/sdk');
const { betaZodOutputFormat } = require('@anthropic-ai/sdk/helpers/beta/zod');
const db = require('../config/db');
const settings = require('./settings');
const { ApiError } = require('../utils/http');

const AnthropicClient = Anthropic.default || Anthropic;

// Server-side refusal fallback: if the primary model declines, the API re-runs
// the request on Anthropic's recommended substitute inside the same call.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// A PDF is sent base64-encoded and the request is capped at 32 MB, so the
// source file must stay comfortably under that after the ~4/3 expansion.
const MAX_PDF_BYTES = 22 * 1024 * 1024;

// Request options that only some models accept. Server-side fallbacks are
// documented for Claude Opus 5 and the Fable line; effort is rejected by
// Haiku 4.5. Sending either to a model that does not take it is a 400, so an
// administrator choosing another model in Settings must not break every call.
function modelOptions(cfg) {
  const opts = {};
  if (/^claude-(opus-5|fable-5)/.test(cfg.model)) {
    opts.betas = [FALLBACK_BETA];
    opts.fallbacks = 'default';
  }
  const effortOk = !/^claude-haiku/.test(cfg.model) && ['low', 'medium', 'high', 'xhigh', 'max'].includes(cfg.effort);
  return { opts, effort: effortOk ? cfg.effort : null };
}

let client = null;
let clientKey = null;

async function config() {
  return {
    enabled: await settings.getBool('ai.enabled', false),
    apiKey: (await settings.get('secret.ai.anthropic_api_key', null)) || process.env.ANTHROPIC_API_KEY || null,
    model: await settings.get('ai.model', 'claude-opus-5'),
    effort: await settings.get('ai.effort', 'high'),
    dailyLimit: Number(await settings.get('ai.daily_limit', 40)),
  };
}

function getClient(apiKey) {
  if (!client || clientKey !== apiKey) {
    client = new AnthropicClient({ apiKey, maxRetries: 2, timeout: 120000 });
    clientKey = apiKey;
  }
  return client;
}

async function usedToday(userId) {
  const row = await db.one(
    'SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND created_at >= CURDATE()', [userId],
  );
  return Number(row.n);
}

// Throws a 4xx the UI can show when a feature cannot run for this person.
async function assertAvailable(req) {
  const cfg = await config();
  if (!cfg.enabled || !cfg.apiKey) {
    throw ApiError.unprocessable('AI features are not configured yet. An administrator can add an API key in Settings.');
  }
  if (!req.isSuper && cfg.dailyLimit > 0) {
    const used = await usedToday(req.user.id);
    if (used >= cfg.dailyLimit) {
      throw new ApiError(429, `You have used today's ${cfg.dailyLimit} AI requests. The limit resets at midnight.`);
    }
  }
  return cfg;
}

async function status(req) {
  const cfg = await config();
  const available = cfg.enabled && !!cfg.apiKey;
  return {
    available,
    reason: available ? null : 'AI features are not configured yet.',
    model: available ? cfg.model : null,
    dailyLimit: cfg.dailyLimit,
    usedToday: req ? await usedToday(req.user.id) : 0,
  };
}

async function record(userId, feature, { model, usage, status: st = 'ok', error = null }) {
  await db.exec(
    'INSERT INTO ai_usage (user_id, feature, model, input_tokens, output_tokens, status, error) VALUES (?,?,?,?,?,?,?)',
    [userId, feature, model || null,
      usage ? (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0) : null,
      usage ? usage.output_tokens : null, st, error ? String(error).slice(0, 500) : null],
  ).catch((e) => console.error('[ai] usage log failed', e.message));
}

// Maps SDK errors to messages a college administrator can act on. Most-specific
// first; anything unrecognised is logged in full and reported generically.
function friendlyError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof AnthropicClient.AuthenticationError) {
    return ApiError.unprocessable('The AI API key was rejected. Check the key in Settings.');
  }
  if (err instanceof AnthropicClient.PermissionDeniedError) {
    return ApiError.unprocessable('The AI API key does not have access to the selected model.');
  }
  if (err instanceof AnthropicClient.NotFoundError) {
    return ApiError.unprocessable('The selected AI model was not found. Check the model name in Settings.');
  }
  if (err instanceof AnthropicClient.RateLimitError) {
    return new ApiError(429, 'The AI service is busy right now. Please try again in a minute.');
  }
  if (err instanceof AnthropicClient.BadRequestError) {
    return ApiError.unprocessable(`The AI service could not process this request: ${err.message}`);
  }
  if (err instanceof AnthropicClient.APIConnectionError) {
    return new ApiError(503, 'Could not reach the AI service. Please try again shortly.');
  }
  if (err instanceof AnthropicClient.APIError) {
    console.error('[ai] API error', err.status, err.message);
    return new ApiError(503, 'The AI service returned an error. Please try again shortly.');
  }
  console.error('[ai] unexpected error', err);
  return new ApiError(500, 'Something went wrong while talking to the AI service.');
}

// --- Content helpers --------------------------------------------------------

// A course material as a document block, cached so follow-up questions about
// the same file do not pay to re-read it.
function documentBlock({ buffer, mimeType, title }) {
  if (mimeType === 'application/pdf') {
    if (buffer.length > MAX_PDF_BYTES) {
      throw ApiError.unprocessable('This PDF is too large for the AI to read (limit about 22 MB).');
    }
    return {
      type: 'document',
      title,
      source: { type: 'base64', media_type: 'application/pdf', data: buffer.toString('base64') },
      cache_control: { type: 'ephemeral' },
    };
  }
  if (/^text\//.test(mimeType || '')) {
    return {
      type: 'document',
      title,
      source: { type: 'text', media_type: 'text/plain', data: buffer.toString('utf8') },
      cache_control: { type: 'ephemeral' },
    };
  }
  throw ApiError.unprocessable('The AI can read PDF and plain-text materials. Upload the notes as a PDF to ask about them.');
}

// --- Structured output ------------------------------------------------------

async function structured(req, feature, { system, content, schema, maxTokens = 16000 }) {
  if (!schema) throw new Error(`structured(${feature}) called without a schema`);
  const cfg = await assertAvailable(req);
  const anthropic = getClient(cfg.apiKey);

  let message;
  try {
    const { opts, effort } = modelOptions(cfg);
    message = await anthropic.beta.messages.parse({
      model: cfg.model,
      max_tokens: maxTokens,
      ...opts,
      output_config: { ...(effort ? { effort } : {}), format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: 'user', content }],
    });
  } catch (err) {
    const friendly = friendlyError(err);
    await record(req.user.id, feature, { model: cfg.model, status: 'error', error: err.message });
    throw friendly;
  }

  if (message.stop_reason === 'refusal') {
    await record(req.user.id, feature, { model: message.model, usage: message.usage, status: 'refused' });
    throw ApiError.unprocessable('The AI declined this request. Try rephrasing it.');
  }
  if (message.stop_reason === 'max_tokens' || !message.parsed_output) {
    await record(req.user.id, feature, { model: message.model, usage: message.usage, status: 'error', error: `unusable output (${message.stop_reason})` });
    throw ApiError.unprocessable('The AI response was incomplete. Try asking for fewer items.');
  }

  await record(req.user.id, feature, { model: message.model, usage: message.usage });
  return message.parsed_output;
}

// --- Streaming chat over Server-Sent Events --------------------------------

async function streamChat(req, res, feature, { system, messages, maxTokens = 16000 }) {
  // Configuration problems are ordinary JSON errors, raised before any SSE
  // header is written, so the client shows them like any other failure.
  const cfg = await assertAvailable(req);
  const anthropic = getClient(cfg.apiKey);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // nginx must not hold the stream
  res.flushHeaders();

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    if (typeof res.flush === 'function') res.flush(); // compression middleware
  };

  const { opts, effort } = modelOptions(cfg);
  const stream = anthropic.beta.messages.stream({
    model: cfg.model,
    max_tokens: maxTokens,
    ...opts,
    ...(effort ? { output_config: { effort } } : {}),
    system,
    messages,
  });

  let closed = false;
  req.on('close', () => {
    closed = true;
    stream.abort();
  });

  try {
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        send('delta', { text: event.delta.text });
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      send('error', { message: 'The AI declined to answer this. Try rephrasing your question.' });
      await record(req.user.id, feature, { model: final.model, usage: final.usage, status: 'refused' });
    } else {
      send('done', { stop_reason: final.stop_reason });
      await record(req.user.id, feature, { model: final.model, usage: final.usage });
    }
  } catch (err) {
    if (!closed) {
      const friendly = friendlyError(err);
      send('error', { message: friendly.message });
      await record(req.user.id, feature, { model: cfg.model, status: 'error', error: err.message });
    }
  } finally {
    if (!closed) res.end();
  }
}

module.exports = {
  config, status, assertAvailable, structured, streamChat, documentBlock, friendlyError, MAX_PDF_BYTES,
};
