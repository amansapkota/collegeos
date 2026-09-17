'use strict';
// eSewa (ePay v2) and Khalti (KPG-2) online payments.
//
// The trust model is the same for both: whatever the browser brings back on
// the redirect is only a hint about which attempt to check. The payment is
// recorded after a server-to-server status call confirms it, for exactly the
// amount we asked for, and recording is idempotent - a double redirect, a
// refresh, or an admin pressing "verify" cannot pay an invoice twice.
const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const settings = require('./settings');
const notify = require('./notify');
const { nextNumber, refreshInvoice, receiptPrefix } = require('./ledger');
const { ApiError } = require('../utils/http');

// eSewa publishes these sandbox credentials for every integrator; they are
// used only when the environment is "test" and no merchant values are saved.
const ESEWA_TEST = { productCode: 'EPAYTEST', secret: '8gBm/:&EnhH.1/q' };

const ESEWA_URLS = {
  test: {
    form: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
    status: 'https://rc.esewa.com.np/api/epay/transaction/status/',
  },
  live: {
    form: 'https://epay.esewa.com.np/api/epay/main/v2/form',
    status: 'https://epay.esewa.com.np/api/epay/transaction/status/',
  },
};

const KHALTI_URLS = {
  test: 'https://dev.khalti.com/api/v2/',
  live: 'https://khalti.com/api/v2/',
};

const money = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\.00$/, '');

async function config() {
  const esewaEnv = (await settings.get('payments.esewa.environment', 'test')) === 'live' ? 'live' : 'test';
  const khaltiEnv = (await settings.get('payments.khalti.environment', 'test')) === 'live' ? 'live' : 'test';
  const esewaCode = await settings.get('payments.esewa.product_code', null);
  const esewaSecret = await settings.get('secret.payments.esewa.secret_key', null);
  const khaltiSecret = await settings.get('secret.payments.khalti.secret_key', null);

  return {
    esewa: {
      enabled: await settings.getBool('payments.esewa.enabled', false),
      environment: esewaEnv,
      productCode: esewaCode || (esewaEnv === 'test' ? ESEWA_TEST.productCode : null),
      secret: esewaSecret || (esewaEnv === 'test' ? ESEWA_TEST.secret : null),
      urls: ESEWA_URLS[esewaEnv],
    },
    khalti: {
      enabled: await settings.getBool('payments.khalti.enabled', false),
      environment: khaltiEnv,
      secret: khaltiSecret,
      base: KHALTI_URLS[khaltiEnv],
    },
  };
}

// What the UI may know: which gateways can be used right now.
async function publicConfig() {
  const c = await config();
  return {
    esewa: c.esewa.enabled && !!c.esewa.productCode && !!c.esewa.secret,
    khalti: c.khalti.enabled && !!c.khalti.secret,
    esewaEnvironment: c.esewa.environment,
    khaltiEnvironment: c.khalti.environment,
  };
}

// --- eSewa signature -------------------------------------------------------

function esewaSign(fields, signedNames, secret) {
  const message = signedNames.split(',').map((name) => `${name}=${fields[name]}`).join(',');
  return crypto.createHmac('sha256', secret).update(message).digest('base64');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// --- Initiation ------------------------------------------------------------

async function initiate({ req, invoice, student, gateway, amount }) {
  const c = await config();
  const pub = await publicConfig();
  if (!pub[gateway]) throw ApiError.unprocessable(`${gateway === 'esewa' ? 'eSewa' : 'Khalti'} payments are not enabled`);

  const uuid = `ACO-${invoice.id}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`.toUpperCase();
  const intent = await db.exec(
    `INSERT INTO payment_intents (transaction_uuid, gateway, invoice_id, student_id, user_id, amount)
     VALUES (?,?,?,?,?,?)`,
    [uuid, gateway, invoice.id, student.id, req.user.id, amount],
  );

  if (gateway === 'esewa') {
    const fields = {
      amount: money(amount),
      tax_amount: '0',
      total_amount: money(amount),
      transaction_uuid: uuid,
      product_code: c.esewa.productCode,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: `${env.appUrl}/api/pay/esewa/return`,
      failure_url: `${env.appUrl}/api/pay/esewa/failure?uuid=${encodeURIComponent(uuid)}`,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
    };
    fields.signature = esewaSign(fields, fields.signed_field_names, c.esewa.secret);
    // eSewa only accepts a browser form POST, so the page auto-submits these.
    return { intentId: intent.insertId, gateway, method: 'form', action: c.esewa.urls.form, fields };
  }

  // Khalti: the server creates the session and the browser is redirected.
  const body = {
    return_url: `${env.appUrl}/api/pay/khalti/return`,
    website_url: env.appUrl,
    amount: Math.round(Number(amount) * 100), // paisa
    purchase_order_id: uuid,
    purchase_order_name: `Invoice ${invoice.invoice_no}`,
    customer_info: {
      name: req.user.full_name,
      email: req.user.email,
      ...(req.user.phone ? { phone: String(req.user.phone).replace(/\D/g, '').slice(-10) } : {}),
    },
  };
  const response = await fetch(`${c.khalti.base}epayment/initiate/`, {
    method: 'POST',
    headers: { Authorization: `Key ${c.khalti.secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  await db.exec('UPDATE payment_intents SET gateway_ref = ?, last_response = ? WHERE id = ?',
    [data.pidx || null, JSON.stringify(data), intent.insertId]);

  if (!response.ok || !data.payment_url) {
    await db.exec("UPDATE payment_intents SET status = 'failed' WHERE id = ?", [intent.insertId]);
    const detail = data.detail || data.error_key || Object.values(data).flat().join(' ') || `HTTP ${response.status}`;
    // A 4xx the operator can fix (bad key, bad amount), not a server fault.
    throw ApiError.unprocessable(`Khalti could not start the payment: ${detail}`);
  }
  return { intentId: intent.insertId, gateway, method: 'redirect', url: data.payment_url };
}

// --- Completion (shared, idempotent) ----------------------------------------

async function complete(intentId, { gatewayRef, raw }) {
  const result = await db.tx(async (t) => {
    // Row lock: two concurrent verifications of the same intent serialise here.
    const intent = await t.one('SELECT * FROM payment_intents WHERE id = ? FOR UPDATE', [intentId]);
    if (!intent) throw ApiError.notFound('Payment attempt not found');
    if (intent.status === 'completed') return { intent, already: true };

    const method = intent.gateway;
    const receiptNo = await nextNumber(t, 'payments', 'receipt_no', await receiptPrefix());
    const pay = await t.exec(
      `INSERT INTO payments
        (receipt_no, invoice_id, student_id, amount, method, reference, gateway_txn, paid_at, received_by, notes, status)
       VALUES (?,?,?,?,?,?,?,NOW(),NULL,?, 'confirmed')`,
      [receiptNo, intent.invoice_id, intent.student_id, intent.amount, method,
        intent.transaction_uuid, gatewayRef || null, `Paid online via ${method === 'esewa' ? 'eSewa' : 'Khalti'}`],
    );
    await t.exec(
      "UPDATE payment_intents SET status = 'completed', payment_id = ?, gateway_ref = COALESCE(?, gateway_ref), last_response = ?, completed_at = NOW() WHERE id = ?",
      [pay.insertId, gatewayRef || null, JSON.stringify(raw || {}), intent.id],
    );
    await refreshInvoice(t, intent.invoice_id);
    return { intent, paymentId: pay.insertId, receiptNo, already: false };
  });

  if (!result.already) {
    const who = await db.one('SELECT user_id FROM students WHERE id = ?', [result.intent.student_id]);
    const recipients = [who && who.user_id, result.intent.user_id].filter(Boolean);
    notify.push(recipients, {
      kind: 'payment',
      title: 'Payment received',
      body: `Receipt ${result.receiptNo} for NPR ${money(result.intent.amount)} (paid online).`,
      link: `/finance/invoices/${result.intent.invoice_id}`,
    }).catch(() => {});
  }
  return result;
}

async function markIntent(intentId, status, raw) {
  await db.exec(
    "UPDATE payment_intents SET status = ?, last_response = ? WHERE id = ? AND status = 'initiated'",
    [status, JSON.stringify(raw || {}), intentId],
  );
}

// --- Verification ----------------------------------------------------------

async function verifyEsewa(intent) {
  const c = await config();
  const url = `${c.esewa.urls.status}?product_code=${encodeURIComponent(c.esewa.productCode)}`
    + `&total_amount=${encodeURIComponent(money(intent.amount))}`
    + `&transaction_uuid=${encodeURIComponent(intent.transaction_uuid)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));

  if (data.status === 'COMPLETE') {
    if (Math.abs(Number(data.total_amount) - Number(intent.amount)) > 0.009) {
      await markIntent(intent.id, 'amount_mismatch', data);
      return { status: 'amount_mismatch', data };
    }
    const done = await complete(intent.id, { gatewayRef: data.ref_id, raw: data });
    return { status: 'completed', data, ...done };
  }
  if (['CANCELED', 'FULL_REFUND', 'PARTIAL_REFUND', 'AMBIGUOUS', 'NOT_FOUND'].includes(data.status)) {
    // NOT_FOUND right after a cancel is normal; leave "initiated" rows that are
    // young enough to still be in progress, so a slow redirect is not failed early.
    const ageMin = (Date.now() - new Date(intent.created_at).getTime()) / 60000;
    if (data.status !== 'NOT_FOUND' || ageMin > 30) {
      await markIntent(intent.id, data.status === 'NOT_FOUND' ? 'expired' : 'failed', data);
    }
  }
  return { status: String(data.status || 'unknown').toLowerCase(), data };
}

async function verifyKhalti(intent) {
  const c = await config();
  if (!intent.gateway_ref) return { status: 'unknown', data: {} };
  const response = await fetch(`${c.khalti.base}epayment/lookup/`, {
    method: 'POST',
    headers: { Authorization: `Key ${c.khalti.secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pidx: intent.gateway_ref }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));

  if (data.status === 'Completed') {
    if (Math.abs(Number(data.total_amount) / 100 - Number(intent.amount)) > 0.009) {
      await markIntent(intent.id, 'amount_mismatch', data);
      return { status: 'amount_mismatch', data };
    }
    const done = await complete(intent.id, { gatewayRef: data.transaction_id, raw: data });
    return { status: 'completed', data, ...done };
  }
  if (['Expired', 'User canceled', 'Refunded', 'Partially Refunded'].includes(data.status)) {
    await markIntent(intent.id, data.status === 'Expired' ? 'expired' : 'cancelled', data);
  }
  return { status: String(data.status || 'unknown').toLowerCase(), data };
}

async function verify(intent) {
  return intent.gateway === 'esewa' ? verifyEsewa(intent) : verifyKhalti(intent);
}

// eSewa's success redirect carries base64 JSON with its own HMAC. A bad
// signature means the request did not come from eSewa - it is rejected
// before we even look the attempt up, and the status call is still the
// authority either way.
async function decodeEsewaReturn(encoded) {
  let data;
  try {
    data = JSON.parse(Buffer.from(String(encoded || ''), 'base64').toString('utf8'));
  } catch (e) {
    return { ok: false, reason: 'Malformed response from eSewa' };
  }
  const c = await config();
  if (!data || !data.signed_field_names || !data.signature) return { ok: false, reason: 'Unsigned response' };
  const expected = esewaSign(data, data.signed_field_names, c.esewa.secret);
  if (!safeEqual(expected, data.signature)) return { ok: false, reason: 'Signature mismatch', data };
  return { ok: true, data };
}

module.exports = {
  config, publicConfig, initiate, verify, complete, decodeEsewaReturn, esewaSign,
};
