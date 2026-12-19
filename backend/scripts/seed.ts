// Demo data for Zhytomyr: 10 verified venues, 45 offers and demo accounts.
// Run from backend/: npm run seed.
// Safe to run again: existing accounts are reused without changing passwords or roles;
// missing demo accounts are created, and venues and offers are recreated to refresh pickup times.
// Run this seed on the morning of the demo to make pickup times fresh.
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
  { key: 'owner4', phone: '+380500000004', name: 'Тарас (Кава поруч)', role: 'venue' },
  { key: 'owner5', phone: '+380500000005', name: 'Оксана (Домашня тарілка)', role: 'venue' },
  { key: 'owner6', phone: '+380500000006', name: 'Микола (Золотий колос)', role: 'venue' },
  { key: 'owner7', phone: '+380500000007', name: 'Марина (Ваніль)', role: 'venue' },
  { key: 'owner8', phone: '+380500000008', name: 'Артем (Рис і Норі)', role: 'venue' },
  { key: 'owner9', phone: '+380500000009', name: 'Ірина (Зелена виделка)', role: 'venue' },
  { key: 'owner10', phone: '+380500000011', name: 'Олена (Теплий хліб)', role: 'venue' },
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
  {
    owner: 'owner4',
    name: 'Кав’ярня «Кава поруч»',
    address: 'вул. Київська, 24, Житомир',
    lat: 50.25644806911112,
    lng: 28.665969567765853,
    phone: '+380412400104',
    openingHours: 'Пн–Нд 08:00–21:00',
  },
  {
    owner: 'owner5',
    name: 'Кафе «Домашня тарілка»',
    address: 'вул. Вітрука, 15, Житомир',
    lat: 50.25143241366813,
    lng: 28.7035024677655,
    phone: '+380412400105',
    openingHours: 'Пн–Нд 09:00–21:00',
  },
  {
    owner: 'owner6',
    name: 'Пекарня «Золотий колос»',
    address: 'вул. Слобідська, 12, Житомир',
    lat: 50.22520998362136,
    lng: 28.72019779659966,
    phone: '+380412400106',
    openingHours: 'Пн–Нд 07:00–20:00',
  },
  {
    owner: 'owner7',
    name: 'Кондитерська «Ваніль»',
    address: 'вул. Чуднівська, 48, Житомир',
    lat: 50.24550076573116,
    lng: 28.647472396601078,
    phone: '+380412400107',
    openingHours: 'Пн–Нд 09:00–20:00',
  },
  {
    owner: 'owner8',
    name: 'Суші-бар «Рис і Норі»',
    address: 'вул. Велика Бердичівська, 55, Житомир',
    lat: 50.249196079947474,
    lng: 28.67696586776529,
    phone: '+380412400108',
    openingHours: 'Пн–Нд 10:00–22:00',
  },
  {
    owner: 'owner9',
    name: 'Кафе «Зелена виделка»',
    address: 'вул. Бориса Тена, 92, Житомир',
    lat: 50.26120947168018,
    lng: 28.69406646776625,
    phone: '+380412400109',
    openingHours: 'Пн–Нд 09:00–21:00',
  },
  {
    owner: 'owner10',
    name: 'Пекарня «Теплий хліб»',
    address: 'вул. Покровська, 55, Житомир',
    lat: 50.26626740491672,
    lng: 28.657516220725473,
    phone: '+380412400110',
    openingHours: 'Пн–Нд 07:00–21:00',
  },
] as const;

// [venueIndex, title, description, category, price UAH, old price UAH, qty, hours until pickup ends (10-24)]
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
  [1, 'Узвар домашній 0,5 л', 'Охолоджений', 'drinks', 15, 35, 6, 18],
  [2, 'Еклери ванільні', 'Набір з 4 штук', 'dessert', 60, 140, 4, 14],
  [2, 'Чизкейк Нью-Йорк', 'Шматок 150 г', 'dessert', 45, 95, 6, 13],
  [2, 'Торт «Медовик»', 'Ціла форма 1 кг', 'dessert', 220, 480, 1, 18],
  [2, 'Макаруни асорті', 'Набір з 6 штук', 'dessert', 70, 160, 3, 18],
  [2, 'Лимонад малиновий 0,3 л', 'Власного приготування', 'drinks', 20, 45, 5, 12],
  [
    9,
    'Круасани з шоколадом',
    'Свіжі листкові круасани з шоколадною начинкою.',
    'bakery',
    42,
    70,
    6,
    12,
  ],
  [
    9,
    'Булочки з корицею',
    'М’які булочки з корицею та цукровою глазур’ю.',
    'bakery',
    36,
    60,
    8,
    18,
  ],
  [9, 'Хліб на заквасці', 'Пшенично-житній хліб на натуральній заквасці.', 'bakery', 48, 80, 4, 20],
  [9, 'Слойки з яблуком', 'Рум’яні слойки з яблучною начинкою.', 'bakery', 30, 50, 7, 11],
  [5, 'Булочки з маком', 'Солодкі дріжджові булочки з маковою начинкою.', 'bakery', 39, 65, 5, 18],
  [
    5,
    'Багет із кунжутом',
    'Хрусткий пшеничний багет із кунжутною скоринкою.',
    'bakery',
    35,
    50,
    3,
    22,
  ],
  [4, 'Домашній борщ', 'Борщ зі сметаною та свіжою зеленню.', 'ready_meal', 65, 100, 5, 12],
  [
    4,
    'Картопляне пюре з котлетою',
    'Домашня котлета з картопляним пюре.',
    'ready_meal',
    84,
    120,
    4,
    19,
  ],
  [4, 'Гречка з куркою', 'Гречана каша із запеченим курячим філе.', 'ready_meal', 78, 120, 6, 21],
  [4, 'Овочеве рагу', 'Тушковані сезонні овочі із зеленню.', 'ready_meal', 54, 90, 3, 10],
  [
    4,
    'Домашні вареники',
    'Вареники з картоплею та смаженою цибулею.',
    'ready_meal',
    72,
    110,
    8,
    18,
  ],
  [4, 'Курячий суп', 'Суп із куркою, локшиною та овочами.', 'ready_meal', 49, 70, 5, 23],
  [3, 'Лате 350 мл', 'Еспресо з молоком, приготований сьогодні.', 'drinks', 42, 60, 5, 10],
  [3, 'Какао з молоком', 'Шоколадний напій на молоці.', 'drinks', 39, 60, 4, 18],
  [
    6,
    'Чізкейк класичний',
    'Ніжний вершковий чізкейк на пісочній основі.',
    'dessert',
    75,
    125,
    3,
    20,
  ],
  [6, 'Еклери з кремом', 'Набір еклерів із заварним кремом.', 'dessert', 60, 100, 6, 12],
  [6, 'Тістечко медове', 'Медові коржі з ніжним сметанковим кремом.', 'dessert', 55, 80, 4, 22],
  [6, 'Макарони асорті', 'Набір французьких мигдалевих тістечок.', 'dessert', 90, 150, 2, 24],
  [7, 'Рол Філадельфія', 'Рис, норі, вершковий сир та лосось.', 'ready_meal', 135, 200, 4, 12],
  [7, 'Каліфорнія з крабом', 'Рол із крабовою начинкою та огірком.', 'ready_meal', 110, 170, 5, 18],
  [7, 'Запечений рол', 'Запечений рол із сирною шапочкою.', 'ready_meal', 125, 180, 3, 20],
  [7, 'Макі з огірком', 'Класичні макі-роли зі свіжим огірком.', 'ready_meal', 55, 80, 8, 11],
  [7, 'Сет міні-ролів', 'Невеликий набір ролів для однієї людини.', 'ready_meal', 160, 250, 2, 21],
  [
    7,
    'Рол із креветкою',
    'Рол із креветкою, огірком та вершковим сиром.',
    'ready_meal',
    145,
    210,
    4,
    24,
  ],
  [8, 'Боул із куркою', 'Боул із куркою, рисом та свіжими овочами.', 'ready_meal', 95, 150, 4, 12],
  [
    8,
    'Салат із фетою',
    'Свіжі овочі, сир фета та оливкова заправка.',
    'ready_meal',
    70,
    100,
    5,
    18,
  ],
  [8, 'Овочевий мікс', 'Свіжі сезонні овочі для легкого перекусу.', 'groceries', 45, 70, 6, 20],
  [8, 'Смузі з ягодами', 'Напій із ягід та натурального йогурту.', 'drinks', 48, 80, 3, 11],
  [
    8,
    'Сендвіч із куркою',
    'Цільнозерновий сендвіч із куркою та овочами.',
    'ready_meal',
    65,
    100,
    7,
    22,
  ],
  [8, 'Фруктовий набір', 'Добірка свіжих сезонних фруктів.', 'groceries', 60, 90, 5, 24],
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

    // Existing accounts are reused without changing their passwords or roles.
    // New venue owners are created only once.
    const userIds: Record<string, string> = {};

    for (const user of USERS) {
      const { rows: existingUsers } = await client.query<{
        id: string;
        name: string;
        role: string;
      }>(`SELECT id, name, role FROM users WHERE phone = $1`, [user.phone]);

      if (existingUsers[0]) {
        const existing = existingUsers[0];

        if (existing.name !== user.name || existing.role !== user.role) {
          throw new Error(
            `Акаунт ${user.phone} вже існує з іншим ім'ям або роллю. Seed його не змінює.`,
          );
        }

        userIds[user.key] = existing.id;
        continue;
      }

      const { rows: createdUsers } = await client.query<{ id: string }>(
        `INSERT INTO users (phone, password_hash, role, name, terms_accepted_at, terms_version)
         VALUES ($1, $2, $3, $4, now(), $5)
         RETURNING id`,
        [user.phone, passwordHash, user.role, user.name, TERMS_VERSION],
      );

      userIds[user.key] = createdUsers[0].id;
    }

    const ownerIds = USERS.filter((u) => u.role === 'venue').map((u) => userIds[u.key]);
    const adminId = userIds.admin;

    // Remove previous demo venues of these owners.
    // Venues with history are archived instead of deleted.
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
        await client.query('DELETE FROM venues WHERE id = $1', [venue.id]);
      }
    }

    // Venues, already verified so they show in the catalog
    const venueIds: string[] = [];

    for (const venue of VENUES) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO venues (name, address, lat, lng, phone, opening_hours, quality_accepted_at,
                         status, verified_at, verified_by)
     VALUES ($1,$2,$3,$4,$5,$6,now(),'verified',now(),$7::bigint)
     RETURNING id`,
        [venue.name, venue.address, venue.lat, venue.lng, venue.phone, venue.openingHours, adminId],
      );

      venueIds.push(rows[0].id);

      await client.query(
        `INSERT INTO venue_members (user_id, venue_id, role) VALUES ($1::bigint,$2,'owner')`,
        [userIds[venue.owner], rows[0].id],
      );
    }

    // Offers with pickup windows starting now
    for (const [venueIndex, title, description, category, price, oldPrice, qty, hours] of OFFERS) {
      await client.query(
        `INSERT INTO offers (venue_id, title, description, category, price_kop, old_price_kop,
                         qty_total, qty_left, pickup_from, pickup_until, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,now(),now()+make_interval(hours => $8),$9::bigint)`,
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
    console.log(`Done: ${VENUES.length} venues, ${OFFERS.length} offers.`);
    console.log('Existing accounts were reused without changing passwords or roles.');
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
