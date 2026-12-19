import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { acceptAnswer, verifyPayload, type ProviderPayload } from './provider.js';
import { applyProviderEvent, syncPaymentStatus } from '../reservations/reservation.service.js';

// WayForPay talks to us here. Mounted in index.ts:
//   /api/payments  -> POST /wayforpay/callback (server to server, serviceUrl)
//   /payments      -> GET|POST /wayforpay/return (the buyer's browser, returnUrl)

export const paymentApiRouter = Router();
export const paymentReturnRouter = Router();

// The callback body is JSON, but the Content-Type isn't always application/json,
// so read it as text when express.json skipped it
const rawBody = express.text({ type: () => true, limit: '20kb' });

function readPayload(body: unknown): ProviderPayload | null {
  try {
    if (typeof body === 'string') return JSON.parse(body) as ProviderPayload;
    if (body && typeof body === 'object') {
      const object = body as Record<string, unknown>;
      if ('merchantAccount' in object) return object as ProviderPayload;
      // Sent as a form with the whole JSON as the only key
      const keys = Object.keys(object);
      if (keys.length === 1) return JSON.parse(keys[0]) as ProviderPayload;
    }
  } catch {
    return null;
  }
  return null;
}

const callbackLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

// POST /api/payments/wayforpay/callback
paymentApiRouter.post('/wayforpay/callback', callbackLimiter, rawBody, async (req, res) => {
  const payload = readPayload(req.body);
  // Forged or broken: no answer WayForPay would accept, nothing changes
  if (!payload || !payload.orderReference || !verifyPayload(payload)) {
    res.status(400).json({ error: 'Invalid signature' });
    return;
  }
  const result = await applyProviderEvent(payload);
  if (result === 'mismatch') {
    console.error('WayForPay callback with a wrong amount or currency:', payload.orderReference);
  }
  // Signed "accept" even for repeats and unknown orders, so WayForPay stops resending
  res.json(acceptAnswer(String(payload.orderReference)));
});

const returnLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

// The buyer comes back from the payment page (WayForPay POSTs the browser here).
// Cookies may be missing on this cross-site POST, so no login is needed: we only ask
// WayForPay for the real status (signed answer) and send the buyer to their booking page.
paymentReturnRouter.all('/wayforpay/return', returnLimiter, async (req, res) => {
  const id = String(req.query.reservation ?? '');
  if (!/^\d{1,18}$/.test(id)) {
    res.redirect(303, '/');
    return;
  }
  await syncPaymentStatus(id);
  res.redirect(303, `/reservations/${id}`);
});
