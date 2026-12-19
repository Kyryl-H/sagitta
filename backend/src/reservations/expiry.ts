import { pool } from '../db/pool.js';
import { requestRefund } from './reservation.service.js';

// Background job, once a minute. Every query is idempotent: running it twice, or at the same
// moment as a callback, changes nothing extra (UPDATE ... WHERE status = expected).

const EVERY_MS = 60 * 1000;

export async function runExpiry(): Promise<void> {
  // 1) Not paid in time: payment expired, booking released, stock back.
  //    Same lock order as the callback: payments -> reservations -> offers.
  await pool.query(
    `WITH p AS (
       UPDATE payments p SET status = 'expired'
         FROM reservations r
        WHERE r.id = p.reservation_id AND p.status = 'pending'
          AND r.status = 'pending_payment' AND r.pay_until <= now()
       RETURNING p.reservation_id
     ), r AS (
       UPDATE reservations SET status = 'payment_failed'
         FROM p WHERE reservations.id = p.reservation_id AND reservations.status = 'pending_payment'
       RETURNING offer_id, quantity
     ), per_offer AS (
       SELECT offer_id, sum(quantity)::int AS qty FROM r GROUP BY offer_id
     )
     UPDATE offers o SET qty_left = o.qty_left + po.qty FROM per_offer po WHERE o.id = po.offer_id`,
  );

  // 2) Paid but nobody came before the window closed (+15 min grace): no-show.
  //    The venue keeps the money, the buyer was told so before paying.
  await pool.query(
    `UPDATE reservations SET status = 'expired'
      WHERE status = 'active' AND expires_at <= now()`,
  );

  // 3) Leftovers offered to funds that nobody accepted in time
  await pool.query(
    `UPDATE donations SET status = 'expired'
      WHERE status = 'offered' AND pickup_until <= now()`,
  );

  // 4) Refunds that didn't reach the provider (server restart, network): try again
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM payments
      WHERE refund_status = 'pending' AND refund_requested_at < now() - interval '1 minute'
      ORDER BY refund_requested_at
      LIMIT 20`,
  );
  for (const { id } of rows) await requestRefund(id);
}

// Started from index.ts. One run at a time; an error is logged and the next minute tries again.
export function startExpiryJob(): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runExpiry();
    } catch (err) {
      console.error('Expiry job failed:', (err as Error).message);
    } finally {
      running = false;
    }
  };
  setInterval(tick, EVERY_MS).unref();
  void tick();
}
