import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import { SITE_URL } from '../config.js';
import { HttpError } from '../utils/http-error.js';
import * as wayforpay from '../payments/provider.js';
import {
  commissionKop,
  MAX_LIVE_RESERVATIONS,
  PAY_MINUTES,
  type CreateReservationInput,
  type VenueScope,
} from './reservation.schemas.js';

// Lock order in every transaction: users -> payments -> reservations -> offers.
// The webhook, the cron job and the buyer can touch the same rows at the same moment;
// one order everywhere means they wait for each other instead of deadlocking.

const NOT_FOUND = 'Бронь не знайдено';
// After the pickup window ends the venue still has 15 minutes before it's a no-show
const GRACE_MINUTES = 15;
const CODE_ATTEMPTS = 5;

export type ReservationStatus =
  'pending_payment' | 'payment_failed' | 'active' | 'picked_up' | 'cancelled' | 'expired';

type ReservationRow = {
  id: string;
  status: ReservationStatus;
  code: string;
  quantity: number;
  unit_price_kop: number;
  total_kop: number;
  pay_until: Date;
  expires_at: Date;
  created_at: Date;
  paid_at: Date | null;
  picked_up_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  offer_id: string;
  offer_title: string;
  offer_photo_url: string | null;
  offer_category: string;
  pickup_from: Date;
  pickup_until: Date;
  venue_id: string;
  venue_name: string;
  venue_address: string;
  venue_phone: string;
  venue_lat: number;
  venue_lng: number;
  refund_status: string | null;
  buyer_name: string;
};

const FIELDS = `r.id, r.status, r.code, r.quantity, r.unit_price_kop, r.total_kop, r.pay_until,
  r.expires_at, r.created_at, r.paid_at, r.picked_up_at, r.cancelled_at, r.cancel_reason,
  o.id AS offer_id, o.title AS offer_title, o.photo_url AS offer_photo_url,
  o.category AS offer_category, o.pickup_from, o.pickup_until,
  v.id AS venue_id, v.name AS venue_name, v.address AS venue_address, v.phone AS venue_phone,
  v.lat AS venue_lat, v.lng AS venue_lng,
  p.refund_status, u.name AS buyer_name`;

const FROM = `FROM reservations r
  JOIN offers o ON o.id = r.offer_id
  JOIN venues v ON v.id = r.venue_id
  JOIN users u ON u.id = r.buyer_id
  LEFT JOIN payments p ON p.reservation_id = r.id`;

const CODE_VISIBLE: ReservationStatus[] = ['active', 'picked_up'];

// What the buyer sees. The code appears only once the booking is paid.
function toBuyerDto(row: ReservationRow) {
  return {
    id: row.id,
    status: row.status,
    code: CODE_VISIBLE.includes(row.status) ? row.code : null,
    quantity: row.quantity,
    unitPriceKop: row.unit_price_kop,
    totalKop: row.total_kop,
    payUntil: row.pay_until,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    pickedUpAt: row.picked_up_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    // null | pending | succeeded | failed: money on its way back
    refundStatus: row.refund_status,
    offer: {
      id: row.offer_id,
      title: row.offer_title,
      photoUrl: row.offer_photo_url,
      category: row.offer_category,
      pickupFrom: row.pickup_from,
      pickupUntil: row.pickup_until,
    },
    venue: {
      id: row.venue_id,
      name: row.venue_name,
      address: row.venue_address,
      phone: row.venue_phone,
      lat: row.venue_lat,
      lng: row.venue_lng,
    },
  };
}

// What the venue sees: never the code (the buyer tells it), only the buyer's name
function toVenueDto(row: ReservationRow) {
  return {
    id: row.id,
    status: row.status,
    quantity: row.quantity,
    totalKop: row.total_kop,
    buyerName: row.buyer_name,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    pickedUpAt: row.picked_up_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    expiresAt: row.expires_at,
    offer: {
      id: row.offer_id,
      title: row.offer_title,
      pickupFrom: row.pickup_from,
      pickupUntil: row.pickup_until,
    },
  };
}

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const orderReference = (reservationId: string) => `izhyk-${reservationId}`;
const randomCode = () => String(randomInt(0, 10000)).padStart(4, '0');

// ---------- Buyer ----------

// "Book and pay": stock goes down at once, so two buyers can never pay for the last piece.
// Returns the booking and the signed payment form.
export async function createReservation(buyerId: string, input: CreateReservationInput) {
  const reservationId = await inTransaction(async (client) => {
    // One booking at a time per buyer, otherwise two tabs could pass the limit together
    await client.query('SELECT 1 FROM users WHERE id = $1::bigint FOR UPDATE', [buyerId]);
    const { rows: live } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM reservations
        WHERE buyer_id = $1::bigint
          AND (status = 'active' OR (status = 'pending_payment' AND pay_until > now()))`,
      [buyerId],
    );
    if (live[0].n >= MAX_LIVE_RESERVATIONS) {
      throw new HttpError(
        409,
        `У вас уже ${MAX_LIVE_RESERVATIONS} активні броні. Заберіть або скасуйте одну з них.`,
      );
    }

    // Atomic: the row is updated only if enough is left, the check and the change are one step
    const { rows: taken } = await client.query<{
      id: string;
      venue_id: string;
      price_kop: number;
      pickup_until: Date;
    }>(
      `UPDATE offers o
          SET qty_left = o.qty_left - $1::int
         FROM venues v
        WHERE o.id = $2::bigint
          AND o.qty_left >= $1::int
          AND o.status = 'active'
          AND o.pickup_until > now() + make_interval(mins => 5)
          AND v.id = o.venue_id
          AND v.status = 'verified'
      RETURNING o.id, o.venue_id, o.price_kop, o.pickup_until`,
      [input.quantity, input.offerId],
    );
    const offer = taken[0];
    if (!offer) {
      // Explain why, the same transaction sees the current row
      const { rows } = await client.query<{ qty_left: number; available: boolean }>(
        `SELECT o.qty_left,
                o.status = 'active' AND o.pickup_until > now() + make_interval(mins => 5)
                  AND v.status = 'verified' AS available
           FROM offers o JOIN venues v ON v.id = o.venue_id
          WHERE o.id = $1::bigint`,
        [input.offerId],
      );
      if (!rows[0]) throw new HttpError(404, 'Пропозицію не знайдено');
      if (!rows[0].available || rows[0].qty_left === 0) {
        throw new HttpError(409, 'Цю пропозицію вже не можна забронювати');
      }
      throw new HttpError(409, `Залишилось лише ${rows[0].qty_left} шт.`, {
        quantity: `Доступно ${rows[0].qty_left} шт.`,
      });
    }

    const total = offer.price_kop * input.quantity;
    // A random code must be unique among live bookings of the venue (partial unique index)
    let created: { id: string } | undefined;
    for (let attempt = 0; attempt < CODE_ATTEMPTS && !created; attempt++) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO reservations
           (offer_id, venue_id, buyer_id, quantity, code, unit_price_kop, total_kop, pay_until, expires_at)
         VALUES ($1::bigint, $2::bigint, $3::bigint, $4::int, $5, $6::int, $7::int,
                 least(now() + make_interval(mins => $8::int), $9::timestamptz),
                 $9::timestamptz + make_interval(mins => $10::int))
         ON CONFLICT (venue_id, code) WHERE status IN ('pending_payment', 'active') DO NOTHING
         RETURNING id`,
        [
          offer.id,
          offer.venue_id,
          buyerId,
          input.quantity,
          randomCode(),
          offer.price_kop,
          total,
          PAY_MINUTES,
          offer.pickup_until,
          GRACE_MINUTES,
        ],
      );
      created = rows[0];
    }
    if (!created) throw new HttpError(503, 'Не вдалося створити бронь, спробуйте ще раз');

    await client.query(
      `INSERT INTO payments (reservation_id, provider, external_id, amount_kop, commission_kop)
       VALUES ($1::bigint, 'wayforpay', $2, $3::int, $4::int)`,
      [created.id, orderReference(created.id), total, commissionKop(total)],
    );
    return created.id;
  });

  return {
    reservation: await getBuyerReservation(buyerId, reservationId),
    checkout: await checkoutFor(buyerId, reservationId),
  };
}

export async function listBuyerReservations(buyerId: string) {
  const { rows } = await pool.query<ReservationRow>(
    `SELECT ${FIELDS} ${FROM}
      WHERE r.buyer_id = $1::bigint
      ORDER BY r.created_at DESC
      LIMIT 100`,
    [buyerId],
  );
  return rows.map(toBuyerDto);
}

export async function getBuyerReservation(buyerId: string, reservationId: string) {
  const { rows } = await pool.query<ReservationRow>(
    `SELECT ${FIELDS} ${FROM} WHERE r.id = $1::bigint AND r.buyer_id = $2::bigint`,
    [reservationId, buyerId],
  );
  if (!rows[0]) throw new HttpError(404, NOT_FOUND);
  return toBuyerDto(rows[0]);
}

// Signed payment form for an unpaid booking. Built fresh every time from stored data,
// so "Pay" works again after a reload while the 15 minutes are not over.
export async function checkoutFor(buyerId: string, reservationId: string) {
  const { rows } = await pool.query<{
    external_id: string;
    order_date: string;
    total_kop: number;
    unit_price_kop: number;
    quantity: number;
    title: string;
    seconds_left: number;
  }>(
    `SELECT p.external_id, extract(epoch FROM p.created_at)::bigint AS order_date,
            r.total_kop, r.unit_price_kop, r.quantity, o.title,
            extract(epoch FROM r.pay_until - now())::int AS seconds_left
       FROM reservations r
       JOIN payments p ON p.reservation_id = r.id
       JOIN offers o ON o.id = r.offer_id
      WHERE r.id = $1::bigint AND r.buyer_id = $2::bigint
        AND r.status = 'pending_payment' AND p.status = 'pending'`,
    [reservationId, buyerId],
  );
  const row = rows[0];
  if (!row) throw new HttpError(409, 'Ця бронь уже не чекає на оплату');
  if (row.seconds_left < 30) throw new HttpError(409, 'Час на оплату вийшов');
  return wayforpay.checkoutForm({
    orderReference: row.external_id,
    orderDate: Number(row.order_date),
    amountKop: row.total_kop,
    productName: row.title,
    productCount: row.quantity,
    productPriceKop: row.unit_price_kop,
    timeoutSeconds: row.seconds_left,
    returnUrl: `${SITE_URL}/payments/wayforpay/return?reservation=${reservationId}`,
    serviceUrl: `${SITE_URL}/api/payments/wayforpay/callback`,
  });
}

// Buyer cancels. Unpaid: the stock comes back and the booking is released.
// Paid: the same plus a full refund, allowed until the pickup window ends.
export async function cancelByBuyer(buyerId: string, reservationId: string) {
  const refundPaymentId = await inTransaction(async (client) => {
    const { rows } = await client.query<{ payment_id: string; status: ReservationStatus }>(
      `SELECT p.id AS payment_id, r.status
         FROM payments p JOIN reservations r ON r.id = p.reservation_id
        WHERE r.id = $1::bigint AND r.buyer_id = $2::bigint
        FOR UPDATE OF p`,
      [reservationId, buyerId],
    );
    if (!rows[0]) throw new HttpError(404, NOT_FOUND);

    if (rows[0].status === 'pending_payment') {
      // Not paid yet: the payment is expired; if the money still arrives later,
      // the callback sees a late success and refunds it automatically
      const { rowCount } = await client.query(
        `WITH p AS (
           UPDATE payments SET status = 'expired' WHERE id = $1::bigint AND status = 'pending'
           RETURNING reservation_id
         ), r AS (
           UPDATE reservations SET status = 'payment_failed'
             FROM p WHERE reservations.id = p.reservation_id AND reservations.status = 'pending_payment'
           RETURNING offer_id, quantity
         )
         UPDATE offers o SET qty_left = o.qty_left + r.quantity FROM r WHERE o.id = r.offer_id`,
        [rows[0].payment_id],
      );
      if (!rowCount) throw new HttpError(409, 'Цю бронь уже не можна скасувати');
      return null;
    }

    return cancelPaid(client, reservationId, 'buyer', 'r.buyer_id = $2::bigint', buyerId);
  });
  if (refundPaymentId) await requestRefund(refundPaymentId);
  return getBuyerReservation(buyerId, reservationId);
}

// Paid booking -> cancelled, stock back, full refund requested. Returns the payment id.
async function cancelPaid(
  client: PoolClient,
  reservationId: string,
  reason: 'buyer' | 'venue_unavailable',
  ownerFilter: string,
  ownerId: string,
): Promise<string> {
  const { rows } = await client.query<{ payment_id: string | null }>(
    `WITH r AS (
       UPDATE reservations r
          SET status = 'cancelled', cancelled_at = now(), cancel_reason = $3::cancel_reason
        WHERE r.id = $1::bigint AND ${ownerFilter}
          AND r.status = 'active' AND r.expires_at > now()
       RETURNING r.id, r.offer_id, r.quantity
     ), p AS (
       UPDATE payments
          SET refund_status = 'pending', refund_requested_at = now()
         FROM r
        WHERE payments.reservation_id = r.id
          AND payments.status = 'succeeded'
          AND payments.refund_status IS NULL
       RETURNING payments.id
     ), o AS (
       UPDATE offers SET qty_left = offers.qty_left + r.quantity
         FROM r WHERE offers.id = r.offer_id
       RETURNING offers.id
     )
     SELECT (SELECT id FROM p) AS payment_id FROM r`,
    [reservationId, ownerId, reason],
  );
  if (!rows[0]) throw new HttpError(409, 'Цю бронь уже не можна скасувати');
  return rows[0].payment_id ?? '';
}

// ---------- Venue ----------

const SCOPE_SQL: Record<VenueScope, string> = {
  // Paid and waiting for pickup: what the cashier works with
  active: `r.status = 'active' AND r.expires_at > now()`,
  // Everything that happened today (Kyiv time), unpaid attempts left out
  today: `r.status NOT IN ('pending_payment', 'payment_failed')
          AND r.created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv'`,
  all: `r.status NOT IN ('pending_payment', 'payment_failed')`,
};

export async function listVenueReservations(venueId: string, scope: VenueScope) {
  const { rows } = await pool.query<ReservationRow>(
    `SELECT ${FIELDS} ${FROM}
      WHERE r.venue_id = $1::bigint AND ${SCOPE_SQL[scope]}
      ORDER BY ${scope === 'active' ? 'o.pickup_until, r.paid_at' : 'r.created_at DESC'}
      LIMIT 200`,
    [venueId],
  );
  return rows.map(toVenueDto);
}

// Cashier types the code: show who and what before handing it out
export async function findByCode(venueId: string, code: string) {
  const { rows } = await pool.query<ReservationRow>(
    `SELECT ${FIELDS} ${FROM}
      WHERE r.venue_id = $1::bigint AND r.code = $2
        AND r.status = 'active' AND r.expires_at > now()`,
    [venueId, code],
  );
  if (!rows[0]) throw new HttpError(404, 'Оплаченої броні з таким кодом немає');
  return toVenueDto(rows[0]);
}

// "Видати": only a paid booking of this venue, a double click changes nothing
export async function redeem(venueId: string, reservationId: string, staffId: string) {
  const { rowCount } = await pool.query(
    `UPDATE reservations
        SET status = 'picked_up', picked_up_at = now(), picked_up_by = $3::bigint
      WHERE id = $1::bigint AND venue_id = $2::bigint
        AND status = 'active' AND expires_at > now()`,
    [reservationId, venueId, staffId],
  );
  if (!rowCount) throw new HttpError(409, 'Цю бронь уже видано, скасовано або час вийшов');
  return getVenueReservation(venueId, reservationId);
}

// "Не можу видати": the venue can't give the food, the buyer gets all the money back
export async function cancelByVenue(venueId: string, reservationId: string) {
  const paymentId = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT p.id FROM payments p JOIN reservations r ON r.id = p.reservation_id
        WHERE r.id = $1::bigint AND r.venue_id = $2::bigint
        FOR UPDATE OF p`,
      [reservationId, venueId],
    );
    if (!rows[0]) throw new HttpError(404, NOT_FOUND);
    return cancelPaid(
      client,
      reservationId,
      'venue_unavailable',
      'r.venue_id = $2::bigint',
      venueId,
    );
  });
  if (paymentId) await requestRefund(paymentId);
  return getVenueReservation(venueId, reservationId);
}

async function getVenueReservation(venueId: string, reservationId: string) {
  const { rows } = await pool.query<ReservationRow>(
    `SELECT ${FIELDS} ${FROM} WHERE r.id = $1::bigint AND r.venue_id = $2::bigint`,
    [reservationId, venueId],
  );
  if (!rows[0]) throw new HttpError(404, NOT_FOUND);
  return toVenueDto(rows[0]);
}

// ---------- Provider events ----------

export type ApplyResult = 'applied' | 'unchanged' | 'unknown' | 'mismatch';

// One provider event (callback or CHECK_STATUS answer) applied to our payment.
// Safe to repeat and to run in any order: every change is "UPDATE ... WHERE status = expected".
export async function applyProviderEvent(payload: wayforpay.ProviderPayload): Promise<ApplyResult> {
  const event = wayforpay.classifyStatus(payload.transactionStatus);
  const { result, refundPaymentId } = await inTransaction(async (client) => {
    // Locks the payment row first: a parallel callback or the cron job waits here
    const { rows } = await client.query<{ id: string; amount_kop: number }>(
      `UPDATE payments
          SET webhook_payload = $2::jsonb, webhook_received_at = now()
        WHERE provider = 'wayforpay' AND external_id = $1
      RETURNING id, amount_kop`,
      [String(payload.orderReference ?? ''), JSON.stringify(payload)],
    );
    const payment = rows[0];
    if (!payment) return { result: 'unknown' as const, refundPaymentId: null };

    // The amount and currency must be ours, otherwise this is not our payment
    if (
      wayforpay.formatAmount(payment.amount_kop) !== String(Number(payload.amount)) ||
      payload.currency !== 'UAH'
    ) {
      return { result: 'mismatch' as const, refundPaymentId: null };
    }

    if (event === 'succeeded') {
      const { rowCount } = await client.query(
        `WITH p AS (
           UPDATE payments SET status = 'succeeded', paid_at = now()
            WHERE id = $1::bigint AND status = 'pending'
           RETURNING reservation_id
         )
         UPDATE reservations r SET status = 'active', paid_at = now()
           FROM p WHERE r.id = p.reservation_id AND r.status = 'pending_payment'`,
        [payment.id],
      );
      if (rowCount) return { result: 'applied' as const, refundPaymentId: null };
      // Late success: the booking already expired or was cancelled, the stock may be sold.
      // The money is taken, so it goes straight back.
      const { rows: late } = await client.query<{ id: string }>(
        `UPDATE payments
            SET status = 'succeeded', paid_at = now(),
                refund_status = 'pending', refund_requested_at = now()
          WHERE id = $1::bigint AND status IN ('failed', 'expired')
        RETURNING id`,
        [payment.id],
      );
      return late[0]
        ? { result: 'applied' as const, refundPaymentId: late[0].id }
        : { result: 'unchanged' as const, refundPaymentId: null };
    }

    if (event === 'failed') {
      const { rowCount } = await client.query(
        `WITH p AS (
           UPDATE payments SET status = 'failed' WHERE id = $1::bigint AND status = 'pending'
           RETURNING reservation_id
         ), r AS (
           UPDATE reservations SET status = 'payment_failed'
             FROM p WHERE reservations.id = p.reservation_id AND reservations.status = 'pending_payment'
           RETURNING offer_id, quantity
         )
         UPDATE offers o SET qty_left = o.qty_left + r.quantity FROM r WHERE o.id = r.offer_id`,
        [payment.id],
      );
      return {
        result: rowCount ? ('applied' as const) : ('unchanged' as const),
        refundPaymentId: null,
      };
    }

    if (event === 'refunded') {
      // Our refund is confirmed, or the test environment refunded the payment by itself
      const { rowCount } = await client.query(
        `UPDATE payments
            SET refund_status = 'succeeded', refunded_at = now(), refund_error = NULL,
                refund_requested_at = coalesce(refund_requested_at, now())
          WHERE id = $1::bigint AND status = 'succeeded'
            AND (refund_status IS NULL OR refund_status IN ('pending', 'failed'))`,
        [payment.id],
      );
      return {
        result: rowCount ? ('applied' as const) : ('unchanged' as const),
        refundPaymentId: null,
      };
    }

    return { result: 'unchanged' as const, refundPaymentId: null };
  });

  if (refundPaymentId) await requestRefund(refundPaymentId);
  return result;
}

// The buyer is back from the payment page: ask WayForPay directly instead of waiting
// for the callback (locally the callback can't reach localhost at all)
export async function syncPaymentStatus(reservationId: string): Promise<void> {
  const { rows } = await pool.query<{ external_id: string }>(
    `SELECT p.external_id FROM payments p
      WHERE p.reservation_id = $1::bigint AND p.status = 'pending'`,
    [reservationId],
  );
  if (!rows[0]) return;
  try {
    const answer = await wayforpay.checkStatus(rows[0].external_id);
    if (answer) await applyProviderEvent(answer);
  } catch (err) {
    console.error('WayForPay CHECK_STATUS failed:', (err as Error).message);
  }
}

// Calls the provider for a pending refund. Network trouble keeps it pending (the cron job
// retries every minute); an explicit refusal marks it failed for the admin to look at.
export async function requestRefund(paymentId: string): Promise<void> {
  const { rows } = await pool.query<{ external_id: string; amount_kop: number }>(
    `UPDATE payments SET refund_requested_at = now()
      WHERE id = $1::bigint AND refund_status = 'pending'
    RETURNING external_id, amount_kop`,
    [paymentId],
  );
  if (!rows[0]) return;
  try {
    const result = await wayforpay.refund(rows[0].external_id, rows[0].amount_kop);
    if (result.ok === false) {
      await pool.query(
        `UPDATE payments SET refund_status = 'failed', refund_error = $2
          WHERE id = $1::bigint AND refund_status = 'pending'`,
        [paymentId, result.error],
      );
    } else if (result.final) {
      await pool.query(
        `UPDATE payments SET refund_status = 'succeeded', refunded_at = now(), refund_error = NULL
          WHERE id = $1::bigint AND refund_status = 'pending'`,
        [paymentId],
      );
    }
    // ok but not final (RefundInProcessing): the "Refunded" callback finishes it
  } catch (err) {
    const message = (err as Error).message.slice(0, 300);
    await pool.query(`UPDATE payments SET refund_error = $2 WHERE id = $1::bigint`, [
      paymentId,
      message,
    ]);
    console.error('WayForPay REFUND failed, will retry:', message);
  }
}
