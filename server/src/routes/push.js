'use strict';
const express = require('express');
const push = require('../services/push');
const { ApiError, asyncHandler } = require('../utils/http');

const router = express.Router();

router.get('/key', asyncHandler(async (req, res) => {
  const { publicKey } = await push.keys();
  res.json({ publicKey });
}));

router.post('/subscribe', asyncHandler(async (req, res) => {
  const ok = await push.subscribe(req.user.id, req.body.subscription, req.headers['user-agent']);
  if (!ok) throw ApiError.unprocessable('That push subscription is not valid');
  res.status(201).json({ ok: true });
}));

router.post('/unsubscribe', asyncHandler(async (req, res) => {
  await push.unsubscribe(req.user.id, req.body.endpoint);
  res.json({ ok: true });
}));

// Sends a notification to the caller's own devices, to confirm it works.
router.post('/test', asyncHandler(async (req, res) => {
  const delivered = await push.sendToUsers([req.user.id], {
    title: 'Notifications are on',
    body: 'You will get alerts for notices, grades, fees and messages here.',
    link: '/dashboard',
    tag: 'test',
  });
  if (!delivered) throw ApiError.unprocessable('No device is subscribed yet. Allow notifications in your browser first.');
  res.json({ ok: true, delivered });
}));

module.exports = router;
