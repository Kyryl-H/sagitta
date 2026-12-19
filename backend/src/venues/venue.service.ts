import { pool } from '../db/pool.js';
import { HttpError } from '../utils/http-error.js';
import type { VenueMemberRole, VenueStatus } from '../auth/auth.middleware.js';
import type { CreateVenueInput, UpdateVenueInput } from './venue.schemas.js';

// One owner can't flood moderation: max 3 venues waiting for review at once
const MAX_PENDING_PER_OWNER = 3;

const VENUE_FIELDS = `v.id, v.name, v.address, v.lat, v.lng, v.phone, v.opening_hours, v.photo_url,
  v.payout_iban, v.status, v.reject_reason, v.verified_at, v.created_at`;

type VenueRow = {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  opening_hours: string;
  photo_url: string | null;
  payout_iban: string | null;
  status: VenueStatus;
  reject_reason: string | null;
  verified_at: Date | null;
  created_at: Date;
};

// Bank details are only for whoever receives the money (owner) and for admins
type ViewerRole = VenueMemberRole | 'admin';
function canSeePayout(role: ViewerRole): boolean {
  return role === 'owner' || role === 'admin';
}

// Status names for messages shown to people
const STATUS_LABELS: Record<VenueStatus, string> = {
  pending: 'на перевірці',
  verified: 'підтверджено',
  rejected: 'відхилено',
  archived: 'в архіві',
};

// snake_case from the DB -> camelCase for the frontend.
// payoutIban is left out entirely for viewers who may not see it.
export function toVenueDto(row: VenueRow, viewer: ViewerRole) {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    phone: row.phone,
    openingHours: row.opening_hours,
    photoUrl: row.photo_url,
    ...(canSeePayout(viewer) ? { payoutIban: row.payout_iban } : {}),
    status: row.status,
    rejectReason: row.reject_reason,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
  };
}

// Creates the venue and makes the user its owner in one transaction:
// a venue without an owner (or an owner without a venue) can never appear
export async function createVenue(userId: string, input: CreateVenueInput) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the user's row so two fast clicks can't both pass the pending limit.
    // The role comes from the DB: the JWT may be up to 15 minutes old.
    const { rows: userRows } = await client.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1::bigint FOR UPDATE',
      [userId],
    );
    if (!userRows[0]) throw new HttpError(401, 'Потрібно увійти');
    if (userRows[0].role !== 'venue') throw new HttpError(403, 'Недостатньо прав');

    const { rows: countRows } = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM venues v
         JOIN venue_members m ON m.venue_id = v.id AND m.role = 'owner'
        WHERE m.user_id = $1::bigint AND v.status = 'pending'`,
      [userId],
    );
    if (countRows[0].count >= MAX_PENDING_PER_OWNER) {
      throw new HttpError(
        409,
        'У вас уже є 3 заклади на перевірці. Дочекайтеся рішення модератора.',
      );
    }

    const { rows } = await client.query<VenueRow>(
      `INSERT INTO venues AS v (name, address, lat, lng, phone, opening_hours, payout_iban, quality_accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       RETURNING ${VENUE_FIELDS}`,
      [
        input.name,
        input.address,
        input.lat,
        input.lng,
        input.phone,
        input.openingHours,
        input.payoutIban,
      ],
    );
    const venue = rows[0];

    await client.query(
      `INSERT INTO venue_members (user_id, venue_id, role) VALUES ($1::bigint, $2, 'owner')`,
      [userId, venue.id],
    );

    await client.query('COMMIT');
    return toVenueDto(venue, 'owner');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Venues where the user is a member, newest first (owner's dashboard / "waiting for review")
export async function listMyVenues(userId: string) {
  const { rows } = await pool.query<VenueRow & { member_role: VenueMemberRole }>(
    `SELECT ${VENUE_FIELDS}, m.role AS member_role
       FROM venues v
       JOIN venue_members m ON m.venue_id = v.id
      WHERE m.user_id = $1::bigint AND v.status <> 'archived'
      ORDER BY v.created_at DESC`,
    [userId],
  );
  return rows.map((row) => ({ ...toVenueDto(row, row.member_role), memberRole: row.member_role }));
}

export async function getVenue(venueId: string, viewer: ViewerRole) {
  const { rows } = await pool.query<VenueRow>(
    `SELECT ${VENUE_FIELDS} FROM venues v WHERE v.id = $1::bigint`,
    [venueId],
  );
  if (!rows[0]) throw new HttpError(404, 'Заклад не знайдено');
  return toVenueDto(rows[0], viewer);
}

// Venue owner (or admin) changes the venue's details and photo. Only sent fields change.
// A rejected venue goes back to moderation after the fix; a verified one stays verified.
export async function updateVenue(
  venueId: string,
  input: UpdateVenueInput,
  newPhotoUrl: string | null,
  viewer: ViewerRole,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query<VenueRow>(
      `SELECT ${VENUE_FIELDS} FROM venues v WHERE v.id = $1::bigint FOR UPDATE`,
      [venueId],
    );
    const current = rows[0];
    if (!current) throw new HttpError(404, 'Заклад не знайдено');
    if (current.status === 'archived') {
      throw new HttpError(409, 'Заклад в архіві, змінювати його не можна');
    }

    const photoUrl = newPhotoUrl ?? (input.removePhoto ? null : current.photo_url);
    const backToReview = current.status === 'rejected';

    const { rows: updated } = await client.query<VenueRow>(
      `UPDATE venues AS v
          SET name = $2, address = $3, lat = $4, lng = $5, phone = $6, opening_hours = $7,
              payout_iban = $8, photo_url = $9,
              status = CASE WHEN $10 THEN 'pending'::org_status ELSE status END,
              reject_reason = CASE WHEN $10 THEN NULL ELSE reject_reason END
        WHERE v.id = $1::bigint
       RETURNING ${VENUE_FIELDS}`,
      [
        venueId,
        input.name ?? current.name,
        input.address ?? current.address,
        input.lat ?? current.lat,
        input.lng ?? current.lng,
        input.phone ?? current.phone,
        input.openingHours ?? current.opening_hours,
        input.payoutIban === undefined ? current.payout_iban : input.payoutIban,
        photoUrl,
        backToReview,
      ],
    );

    await client.query('COMMIT');
    return {
      venue: toVenueDto(updated[0], viewer),
      replacedPhotoUrl:
        current.photo_url && current.photo_url !== photoUrl ? current.photo_url : null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---------- Moderation (admin) ----------

export async function listVenuesForModeration(status: VenueStatus) {
  const { rows } = await pool.query<VenueRow & { owner_name: string; owner_phone: string }>(
    `SELECT ${VENUE_FIELDS}, u.name AS owner_name, u.phone AS owner_phone
       FROM venues v
       JOIN venue_members m ON m.venue_id = v.id AND m.role = 'owner'
       JOIN users u ON u.id = m.user_id
      WHERE v.status = $1
      ORDER BY v.created_at`,
    [status],
  );
  return rows.map((row) => ({
    ...toVenueDto(row, 'admin'),
    owner: { name: row.owner_name, phone: row.owner_phone },
  }));
}

// Changes status only from the allowed states; otherwise explains why not
async function moderate(
  venueId: string,
  sql: string,
  params: unknown[],
  allowedFrom: VenueStatus[],
) {
  const { rows } = await pool.query<VenueRow>(sql, params);
  if (rows[0]) return toVenueDto(rows[0], 'admin');

  const { rows: existing } = await pool.query<{ status: VenueStatus }>(
    'SELECT status FROM venues WHERE id = $1::bigint',
    [venueId],
  );
  if (!existing[0]) throw new HttpError(404, 'Заклад не знайдено');
  const from = allowedFrom.map((status) => `«${STATUS_LABELS[status]}»`).join(', ');
  throw new HttpError(
    409,
    `Заклад має статус «${STATUS_LABELS[existing[0].status]}», змінити можна лише зі статусу ${from}`,
  );
}

export function verifyVenue(venueId: string, adminId: string) {
  return moderate(
    venueId,
    `UPDATE venues AS v
        SET status = 'verified', verified_at = now(), verified_by = $2::bigint, reject_reason = NULL
      WHERE v.id = $1::bigint AND v.status IN ('pending', 'rejected')
      RETURNING ${VENUE_FIELDS}`,
    [venueId, adminId],
    ['pending', 'rejected'],
  );
}

export function rejectVenue(venueId: string, reason: string) {
  return moderate(
    venueId,
    `UPDATE venues AS v
        SET status = 'rejected', reject_reason = $2
      WHERE v.id = $1::bigint AND v.status = 'pending'
      RETURNING ${VENUE_FIELDS}`,
    [venueId, reason],
    ['pending'],
  );
}
