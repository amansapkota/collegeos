'use strict';
// Browser push notifications (Web Push / VAPID). No third-party account is
// needed: the key pair is generated on first use and kept in settings.
const crypto = require('crypto');
const webpush = require('web-push');
const db = require('../config/db');
const env = require('../config/env');
const settings = require('./settings');

let configured = false;

async function keys() {
  let publicKey = await settings.get('push.vapid_public', null);
  let privateKey = await settings.get('secret.push.vapid_private', null);
  if (!publicKey || !privateKey) {
    const pair = webpush.generateVAPIDKeys();
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
    await settings.set('push.vapid_public', publicKey);
    await settings.set('secret.push.vapid_private', privateKey);
  }
  return { publicKey, privateKey };
}

async function ensureConfigured() {
  if (configured) return;
  const { publicKey, privateKey } = await keys();
  const contact = await settings.get('institution.email', 'mail@astracloud.host');
  webpush.setVapidDetails(`mailto:${contact}`, publicKey, privateKey);
  configured = true;
}

const hash = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex');

async function subscribe(userId, sub, userAgent) {
  if (!sub || typeof sub.endpoint !== 'string' || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
    return false;
  }
  if (!/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 700) return false;
  await db.exec(
    `INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth, user_agent)
     VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth)`,
    [userId, sub.endpoint, hash(sub.endpoint), sub.keys.p256dh, sub.keys.auth, (userAgent || '').slice(0, 255)],
  );
  return true;
}

async function unsubscribe(userId, endpoint) {
  await db.exec('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint_hash = ?', [userId, hash(String(endpoint || ''))]);
}

// Fan-out to every device of every user. Dead subscriptions (the browser
// unsubscribed or was uninstalled: 404/410) are removed as they are found.
async function sendToUsers(userIds, { title, body, link, tag }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return 0;
  if (!(await settings.getBool('push.enabled', true))) return 0;
  await ensureConfigured();

  let delivered = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const subs = await db.query(
      `SELECT * FROM push_subscriptions WHERE user_id IN (${slice.map(() => '?').join(',')})`, slice,
    );
    for (const s of subs) {
      const payload = JSON.stringify({
        title,
        body: body || '',
        url: link ? `${env.appUrl}${link}` : env.appUrl,
        tag: tag || undefined,
      });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
        delivered += 1;
        db.exec('UPDATE push_subscriptions SET last_used_at = NOW() WHERE id = ?', [s.id]).catch(() => {});
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await db.exec('DELETE FROM push_subscriptions WHERE id = ?', [s.id]).catch(() => {});
        } else {
          console.error('[push] delivery failed', err.statusCode || '', err.body || err.message);
        }
      }
    }
  }
  return delivered;
}

module.exports = { keys, subscribe, unsubscribe, sendToUsers };
