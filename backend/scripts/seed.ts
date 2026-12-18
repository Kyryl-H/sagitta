// Demo data for Zhytomyr: 3 verified venues, ~15 offers and demo accounts.
// Run from backend/:  npm run seed
// Safe to run again: demo accounts are reused, their venues and offers are recreated,
// so pickup times are fresh (offers live 10-20h — run it on the morning of the demo).
// Guards: runs only on the Neon branch named in SEED_ALLOWED_BRANCH, and never takes over
// an account with a demo phone that was created by a real person.
import 'dotenv/config';
import argon2 from 'argon2';
import { pool } from '../src/db/pool.js';
import { TERMS_VERSION } from '../src/config.js';

// Password comes from env, so it is never stored in the repository
const PASSWORD = process.env.SEED_PASSWORD;
if (!PASSWORD || PASSWORD.length < 8) {
  console.error('Set SEED_PASSWORD (8+ chars) in .env before seeding');
  process.exit(1);
}

// Run only on this Neon branch (current_setting('neon.branch_id')), never on production
const ALLOWED_BRANCH = process.env.SEED_ALLOWED_BRANCH?.trim();
if (!ALLOWED_BRANCH) {
  console.error(
    'Set SEED_ALLOWED_BRANCH in .env to the Neon branch id of the dev database (br-...)',
  );
  process.exit(1);
}

const USERS = [
  { key: 'owner1', phone: '+380500000001', name: 'Олена (Хлібний двір)', role: 'venue' },
  { key: 'owner2', phone: '+380500000002', name: 'Андрій (Смачна хата)', role: 'venue' },
  { key: 'owner3', phone: '+380500000003', name: 'Ірина (Солодкий ранок)', role: 'venue' },
  { key: 'buyer', phone: '+380500000010', name: 'Марія', role: 'buyer' },
  { key: 'admin', phone: '+380500000099', name: 'Адмін Їжика', role: 'admin' },
] as const;

// Venue phones are Zhytomyr landlines (0412 ...), separate from the owners' login phones:
// the venue phone is public on the offer page, the login phone is not
const VENUES = [
  {
    owner: 'owner1',
    name: 'Пекарня «Хлібний двір»',
    address: 'вул. Київська, 15, Житомир',
    lat: 50.25466,
    lng: 28.66398,
    phone: '+380412421531',
    openingHours: 'Пн–Нд 07:00–21:00',
  },
  {
    owner: 'owner2',
    name: 'Кафе «Смачна хата»',
    address: 'вул. Пушкінська, 32, Житомир',
    lat: 50.24781,
    lng: 28.69652,
    phone: '+380412447208',
    openingHours: 'Пн–Пт 09:00–22:00, Сб–Нд 10:00–22:00',
  },
  {
    owner: 'owner3',
    name: 'Кондитерська «Солодкий ранок»',
    address: 'вул. Покровська, 120, Житомир',
    lat: 50.27805,
    lng: 28.61542,
    phone: '+380412435694',
    openingHours: 'Пн–Нд 08:00–20:00',
  },
] as const;

// [venueIndex, title, description, category, price UAH, old price UAH, qty, hours until pickup ends (10-20)]
const OFFERS: [number, string, string, string, number, number, number, number][] = [
  [0, 'Круасани з маслом', 'Свіжі, з ранкової випічки', 'bakery', 25, 60, 6, 10],
  [0, 'Хліб житній', 'Цілий буханець, 700 г', 'bakery', 20, 42, 4, 12],
  [0, 'Булочки з маком', 'Набір з 3 штук', 'bakery', 30, 70, 5, 10],
  [0, 'Піца-слайс з грибами', 'Розігріти 5 хв у духовці', 'ready_meal', 35, 75, 3, 11],
  [0, 'Кава в зернах 250 г', 'Термін придатності спливає за тиждень', 'groceries', 120, 210, 2, 20],
  [1, 'Борщ з пампушками', 'Порція 400 мл', 'ready_meal', 55, 110, 4, 12],
  [1, 'Вареники з картоплею', 'Порція 12 шт, зі сметаною', 'ready_meal', 60, 120, 5, 14],
  [1, 'Котлета по-київськи з пюре', 'Готова страва, порція', 'ready_meal', 85, 170, 3, 10],
  [1, 'Салат «Цезар»', 'Порція 250 г', 'ready_meal', 50, 115, 4, 11],
  [1, 'Узвар домашній 0,5 л', 'Охолоджений', 'drinks', 15, 35, 6, 16],
  [2, 'Еклери ванільні', 'Набір з 4 штук', 'dessert', 60, 140, 4, 15],
  [2, 'Чизкейк Нью-Йорк', 'Шматок 150 г', 'dessert', 45, 95, 6, 13],
  [2, 'Торт «Медовик»', 'Ціла форма 1 кг', 'dessert', 220, 480, 1, 18],
  [2, 'Макаруни асорті', 'Набір з 6 штук', 'dessert', 70, 160, 3, 16],
  [2, 'Лимонад малиновий 0,3 л', 'Власного приготування', 'drinks', 20, 45, 5, 12],
];

async function main() {
  const passwordHash = await argon2.hash(PASSWORD);
  const client = await pool.connect();
  const host = new URL(process.env.DATABASE_URL).host;

  try {
    const { rows: branchRows } = await client.query<{ branch: string | null }>(
      `SELECT current_setting('neon.branch_id', true) AS branch`,
    );
    const branch = branchRows[0].branch || '(not a Neon database)';
    console.log(`Seeding ${host}, Neon branch ${branch} ...`);
    if (branch !== ALLOWED_BRANCH) {
      throw new Error(
        `branch ${branch} is not SEED_ALLOWED_BRANCH (${ALLOWED_BRANCH}). ` +
          'Check DATABASE_URL: the seed deletes and recreates demo data and must never run on production.',
      );
    }

    await client.query('BEGIN');

    // Users: create, or reset password/role of an existing demo account.
    // A phone taken by someone else (different name) is not touched: the seed stops instead.
    // token_version is kept, so re-seeding does not log out demo sessions.
    const userIds: Record<string, string> = {};
    for (const user of USERS) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO users (phone, password_hash, role, name, terms_accepted_at, terms_version)
         VALUES ($1, $2, $3, $4, now(), $5)
         ON CONFLICT (phone) DO UPDATE
           SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role
           WHERE users.name = EXCLUDED.name
         RETURNING id`,
        [user.phone, passwordHash, user.role, user.name, TERMS_VERSION],
      );
      if (!rows[0]) {
        throw new Error(
          `номер ${user.phone} зайнятий справжнім користувачем (інше ім'я), seed його не чіпає`,
        );
      }
      userIds[user.key] = rows[0].id;
    }
    const ownerIds = USERS.filter((u) => u.role === 'venue').map((u) => userIds[u.key]);
    const adminId = userIds.admin;

    // Remove previous demo venues of these owners (offers first: FK is RESTRICT).
    // Venues with history (reservations, donations, payouts all RESTRICT the delete) are archived instead.
    const { rows: oldVenues } = await client.query<{ id: string; has_history: boolean }>(
      `SELECT v.id,
              EXISTS (SELECT 1 FROM reservations r WHERE r.venue_id = v.id)
           OR EXISTS (SELECT 1 FROM donations d WHERE d.venue_id = v.id)
           OR EXISTS (SELECT 1 FROM venue_payouts p WHERE p.venue_id = v.id) AS has_history
         FROM venues v
         JOIN venue_members m ON m.venue_id = v.id AND m.role = 'owner'
        WHERE m.user_id = ANY($1::bigint[])`,
      [ownerIds],
    );
    for (const venue of oldVenues) {
      if (venue.has_history) {
        await client.query(
          `UPDATE offers SET status = 'withdrawn' WHERE venue_id = $1 AND status = 'active'`,
          [venue.id],
        );
        await client.query(`UPDATE venues SET status = 'archived' WHERE id = $1`, [venue.id]);
      } else {
        await client.query('DELETE FROM offers WHERE venue_id = $1', [venue.id]);
        await client.query('DELETE FROM venues WHERE id = $1', [venue.id]); // venue_members cascade
      }
    }

    // Venues, already verified so they show in the catalog
    const venueIds: string[] = [];
    for (const venue of VENUES) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO venues (name, address, lat, lng, phone, opening_hours, quality_accepted_at,
                             status, verified_at, verified_by)
         VALUES ($1, $2, $3, $4, $5, $6, now(), 'verified', now(), $7::bigint)
         RETURNING id`,
        [venue.name, venue.address, venue.lat, venue.lng, venue.phone, venue.openingHours, adminId],
      );
      venueIds.push(rows[0].id);
      await client.query(
        `INSERT INTO venue_members (user_id, venue_id, role) VALUES ($1::bigint, $2, 'owner')`,
        [userIds[venue.owner], rows[0].id],
      );
    }

    // Offers with pickup windows starting now
    for (const [venueIndex, title, description, category, price, oldPrice, qty, hours] of OFFERS) {
      await client.query(
        `INSERT INTO offers (venue_id, title, description, category, price_kop, old_price_kop,
                             qty_total, qty_left, pickup_from, pickup_until, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7, now(), now() + make_interval(hours => $8), $9::bigint)`,
        [
          venueIds[venueIndex],
          title,
          description,
          category,
          price * 100,
          oldPrice * 100,
          qty,
          hours,
          userIds[VENUES[venueIndex].owner],
        ],
      );
    }

    await client.query('COMMIT');
    console.log(`Done: ${USERS.length} users, ${VENUES.length} venues, ${OFFERS.length} offers.`);
    console.log('Demo logins (password = SEED_PASSWORD):');
    for (const user of USERS) console.log(`  ${user.role.padEnd(6)} ${user.phone}  ${user.name}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Seed stopped, nothing was changed:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
