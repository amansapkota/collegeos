'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const db = require('./config/db');
const { authenticate, withProfile } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/error');
const { asyncHandler } = require('./utils/http');

const app = express();

// Behind the panel's nginx, so the client address arrives in X-Forwarded-For.
// Trusting exactly one hop keeps rate limiting and audit IPs honest without
// letting a client spoof the header.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      // eSewa only accepts a browser form POST. Without these, helmet's default
      // form-action 'self' silently blocks the Pay with eSewa button.
      formAction: ["'self'", 'https://rc-epay.esewa.com.np', 'https://epay.esewa.com.np'],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-site' },
}));
app.use(compression());
app.use(cors({ origin: env.nodeEnv === 'production' ? env.appUrl : true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());

app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You are sending requests too quickly. Please slow down.' },
}));

// --- Public endpoints ------------------------------------------------------

app.get('/api/health', asyncHandler(async (req, res) => {
  const started = Date.now();
  let database = 'ok';
  try { await db.query('SELECT 1'); } catch (e) { database = `error: ${e.code || e.message}`; }
  res.json({
    ok: database === 'ok',
    service: env.appName,
    version: require('../package.json').version,
    database,
    latencyMs: Date.now() - started,
    uptimeSeconds: Math.round(process.uptime()),
  });
}));

// The sign-in page needs the institution name and logo before anyone has a
// session, so branding is deliberately open.
app.get('/api/branding', asyncHandler(async (req, res) => {
  const rows = await db.query(
    "SELECT `key`, value FROM settings WHERE `group` = 'institution'",
  ).catch(() => []);
  const out = {};
  for (const r of rows) {
    let v = r.value;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { /* keep raw */ } }
    out[r.key.replace('institution.', '')] = v;
  }
  res.json({
    name: out.name || env.institution.name,
    shortName: out.short_name || env.institution.shortName,
    logoUrl: out.logo_url || env.institution.logoUrl,
    // A second variant for light backgrounds; a white-on-dark logo disappears
    // on the light theme, so the app falls back to the name lockup without it.
    logoLightUrl: out.logo_url_light || null,
    website: out.website || null,
    address: out.address || null,
    phone: out.phone || null,
    email: out.email || null,
    appName: env.appName,
  });
}));

app.use('/api/auth', require('./routes/auth'));

// Payment gateways redirect the browser here with no session header.
app.use('/api/pay', require('./routes/pay').publicRouter);

// Uploaded files carry their own cookie-based check, so this sits outside the
// bearer-token router in order to work from <img> and download links.
app.use('/api/files/doc', require('./routes/docs'));
app.use('/api/files', require('./routes/files'));

// The public product page posts demo requests here without a session.
app.use('/api/public', require('./routes/public'));

// Door check-in devices have no user session: they authenticate with their own
// rotatable device token, so this sits outside the bearer-token router.
app.use('/api/kiosk', require('./routes/kiosk'));

// --- Authenticated API -----------------------------------------------------

const api = express.Router();
api.use(authenticate, withProfile);

api.use('/dashboard', require('./routes/dashboard'));
api.use('/academics', require('./routes/academics'));
api.use('/people', require('./routes/people'));
api.use('/offerings', require('./routes/offerings'));
api.use('/attendance', require('./routes/attendance'));
api.use('/lms', require('./routes/lms'));
api.use('/exams', require('./routes/exams'));
api.use('/quizzes', require('./routes/quizzes'));
api.use('/finance', require('./routes/finance'));
api.use('/hr', require('./routes/hr'));
api.use('/library', require('./routes/library'));
api.use('/comms', require('./routes/comms'));
api.use('/admin', require('./routes/admin'));
api.use('/pay', require('./routes/pay').router);
api.use('/push', require('./routes/push'));
api.use('/ai', require('./routes/ai'));
api.use('/insights', require('./routes/insights'));
api.use('/cards', require('./routes/cards'));

app.use('/api', api);

// --- Single-page app -------------------------------------------------------

// The React build is served from this same process: on a one-core box an extra
// nginx location per asset buys nothing, and keeping one origin means no CORS
// and no second place for the vhost to get out of step.
const WEB_DIR = path.join(__dirname, '..', 'public');
if (fs.existsSync(WEB_DIR)) {
  app.use('/assets', express.static(path.join(WEB_DIR, 'assets'), {
    immutable: true,
    maxAge: '1y',
  }));
  app.get('/sw.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(WEB_DIR, 'sw.js'));
  });
  // The product page at / is plain pre-rendered HTML so search engines and
  // link previews read the full content without running the app.
  app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(path.join(WEB_DIR, 'home.html'));
  });
  app.get(['/home.html', '/index.html'], (req, res) => res.redirect(301, '/'));
  app.use(express.static(WEB_DIR, { index: false, maxAge: '1h' }));

  // Everything else is the signed-in app: nothing there is meant for search
  // results, and the header covers deep links that the robots file cannot.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.sendFile(path.join(WEB_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('text').send(`${env.appName} API is running. The web build is not installed yet.`);
  });
}

app.use(notFound);
app.use(errorHandler);

// --- Boot ------------------------------------------------------------------

async function start() {
  fs.mkdirSync(env.uploads.dir, { recursive: true });

  try {
    await db.query('SELECT 1');
    console.log(`[boot] database ${env.db.database} reachable`);
  } catch (err) {
    console.error('[boot] cannot reach the database:', err.message);
    process.exit(1);
  }

  const server = app.listen(env.port, '127.0.0.1', () => {
    console.log(`[boot] ${env.appName} listening on 127.0.0.1:${env.port} (${env.nodeEnv})`);
  });

  // The panel's nginx holds connections open; without a keep-alive window
  // longer than the proxy's, a request can land on a socket the server is
  // closing and surface as a random 502.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;

  const shutdown = (signal) => {
    console.log(`[boot] ${signal} received, shutting down`);
    server.close(() => db.pool.end().then(() => process.exit(0)).catch(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
