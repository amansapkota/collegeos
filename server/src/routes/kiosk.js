'use strict';
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const checkin = require('../services/checkin');
const { ApiError, asyncHandler } = require('../utils/http');

// The check-in endpoint a door device calls. It has no user session: the
// device authenticates with its own token, which is why the token is stored
// hashed, can be rotated, and can be disabled from the admin screen.
const router = express.Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const deviceAuth = asyncHandler(async (req, res, next) => {
  const token = req.get('x-device-token') || (req.body && req.body.device_token);
  if (!token) throw ApiError.unauthorized('This device is not registered');
  const device = await db.one(
    'SELECT * FROM attendance_devices WHERE token_hash = ?', [sha256(String(token))],
  );
  if (!device) throw ApiError.unauthorized('This device is not registered');
  if (device.status !== 'active') throw ApiError.forbidden('This device has been disabled');
  req.device = device;
  next();
});

// A classroom door sees a burst of taps as a class starts, so the limit is
// generous; it exists to stop someone walking a stolen token through every
// card number, not to pace a queue.
const tapLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `dev:${(req.get('x-device-token') || req.ip || '').slice(0, 64)}`,
  message: { error: 'Too many check-ins from this device. Slow down.' },
});

router.use(deviceAuth);

// What the kiosk shows on its idle screen.
router.get('/hello', asyncHandler(async (req, res) => {
  const room = req.device.room_id
    ? await db.one('SELECT name, code FROM rooms WHERE id = ?', [req.device.room_id])
    : null;
  await db.exec('UPDATE attendance_devices SET last_seen_at = NOW(), last_seen_ip = ? WHERE id = ?',
    [req.ip, req.device.id]).catch(() => {});
  const today = await db.one(
    "SELECT COUNT(*) AS taps FROM attendance_checkins WHERE device_id = ? AND DATE(created_at) = CURDATE() AND result IN ('present','late')",
    [req.device.id],
  );
  res.json({
    device: { id: req.device.id, name: req.device.name },
    room: room ? room.name : null,
    checkedInToday: Number(today.taps),
    serverTime: new Date().toISOString(),
  });
}));

router.post('/checkin', tapLimit, asyncHandler(async (req, res) => {
  const code = String(req.body.code || '').slice(0, 200);
  if (!code) throw ApiError.badRequest('No card was read');

  const out = await checkin.tap({
    code,
    device: req.device,
    source: 'kiosk',
    ip: req.ip,
  });
  await db.exec('UPDATE attendance_devices SET last_seen_at = NOW(), last_seen_ip = ? WHERE id = ?',
    [req.ip, req.device.id]).catch(() => {});

  // A refused tap is a normal outcome for a kiosk, not a transport error: it
  // must render the reason on screen rather than blow up the page.
  res.json(out);
}));

module.exports = router;
