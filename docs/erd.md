# «Їжик» — схема бази даних (MVP, з онлайн-оплатою в sandbox)

PostgreSQL (Neon) · `pg` + чистий SQL · міграції `node-pg-migrate` · назви в БД у snake_case.
Версія 2 (10.12.2026): додано онлайн-оплату в тестовому режимі провайдера (`payments`, `venue_payouts`) і внесено виправлення з `review.md`.

Таблиці MVP: `users`, `venues`, `venue_members`, `funds`, `offers`, `reservations`, `payments`, `venue_payouts`, `donations`.
Таблиці після MVP: `brands`, `venue_invites` (у схемі для них уже є місце, див. §1 і §5.3).

Загальні правила для всієї схеми:

- **PK** — `bigint GENERATED ALWAYS AS IDENTITY`. **Одразу** увімкніть `pg.types.setTypeParser(20, Number)`, тоді id, `count(*)` і `sum()` приходитимуть числами, а не рядками. Значень понад 2^53 у MVP не буде. Сума `integer` у PostgreSQL дає `bigint`, тож у запитах для надійності все одно додаємо `::int`.
- **Гроші** — `integer` у **копійках** (`price_kop = 4500` означає 45,00 грн). Провайдерам передаємо гривні (WayForPay) або копійки (monobank `amount`), перетворення живе в адаптері провайдера.
- **Час** — лише `timestamptz`. Сервер і Neon працюють в UTC. Усе, що «за київським часом», рахується явно через `AT TIME ZONE 'Europe/Kyiv'`, а на `SET TIME ZONE` у сесії не покладаємося.
- **Фото** — лише URL з Cloudinary (`photo_url text`).
- **Статуси** — PostgreSQL `ENUM`.
- `updated_at` оновлює один спільний тригер `set_updated_at()`.
- Права на точку перевіряються в БД на кожному запиті через `venue_members`. JWT містить лише `{ id, role }`.
- **Порядок блокувань** у всіх транзакціях однаковий: `users → payments → reservations → offers`. Він рятує від дедлоків між вебхуком, cron і скасуванням.
- Ніколи не робимо `SELECT *` / `RETURNING *` з `users`, щоб `password_hash` не потрапив у відповідь API.

---

## 1. ERD

```mermaid
erDiagram
    %% ===== MVP =====
    users ||--o{ venue_members : "працює в"
    venues ||--|{ venue_members : "має (хоч 1 owner)"
    users ||--o| funds : "акаунт фонду"
    venues ||--o{ offers : "продає"
    offers |o--o| offers : "copied_from (повторити вчорашнє)"
    offers ||--o{ reservations : "бронюють"
    users ||--o{ reservations : "покупець"
    venues ||--o{ reservations : "venue_id (денормалізовано)"
    reservations ||--|| payments : "оплата"
    venues ||--o{ venue_payouts : "виплати раз на тиждень"
    venue_payouts |o--|{ payments : "входять у виплату"
    offers ||--o| donations : "залишок віддали"
    funds |o--o{ donations : "приймає"
    venues ||--o{ donations : "venue_id (денормалізовано)"

    %% ===== ПІСЛЯ MVP =====
    brands |o--o{ venues : "мережа (після MVP)"
    venues ||--o{ venue_invites : "запрошення (після MVP)"

    users {
        bigint id PK
        text email UK "lower-case"
        text password_hash "bcrypt"
        user_role role "buyer | venue | fund | admin"
        text name
        text phone "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    venues {
        bigint id PK
        text name
        venue_category category "cafe | bakery | shawarma | minimarket | other"
        text address
        float8 lat
        float8 lng
        text phone
        text opening_hours "вільний текст"
        text photo_url "Cloudinary"
        text payout_iban "куди виплачувати, nullable"
        org_status status "pending | verified | rejected | archived"
        text reject_reason
        timestamptz verified_at
        bigint verified_by FK "users.id (адмін)"
        bigint brand_id FK "ПІСЛЯ MVP: brands.id"
        timestamptz created_at
        timestamptz updated_at
    }
    venue_members {
        bigint user_id PK, FK
        bigint venue_id PK, FK
        venue_member_role role "owner | manager | staff"
        timestamptz created_at
    }
    funds {
        bigint id PK
        bigint user_id FK, UK "1 акаунт = 1 фонд"
        text name
        text address
        text phone
        text description
        org_status status "pending | verified | rejected | archived"
        text reject_reason
        timestamptz verified_at
        bigint verified_by FK "users.id (адмін)"
        timestamptz created_at
        timestamptz updated_at
    }
    offers {
        bigint id PK
        bigint venue_id FK
        text title
        text description
        text photo_url "Cloudinary"
        integer price_kop "ціна зі знижкою"
        integer old_price_kop "стара ціна"
        integer qty_total
        integer qty_left "0..qty_total"
        timestamptz pickup_until "забрати до"
        offer_status status "active | withdrawn | expired | donated"
        bigint copied_from_offer_id FK, UK "offers.id, partial unique"
        bigint created_by FK "users.id"
        timestamptz created_at
        timestamptz updated_at
    }
    reservations {
        bigint id PK
        bigint offer_id FK
        bigint venue_id FK "разом з offer_id -> offers(id, venue_id)"
        bigint buyer_id FK "users.id"
        integer quantity
        char code "4 цифри; показується лише після оплати"
        reservation_status status "pending_payment | payment_failed | active | picked_up | cancelled | expired"
        integer unit_price_kop "знімок ціни"
        integer total_kop "unit_price_kop * quantity"
        timestamptz pay_until "дедлайн оплати (~15 хв)"
        timestamptz expires_at "= offers.pickup_until"
        timestamptz created_at
        timestamptz paid_at
        timestamptz picked_up_at
        bigint picked_up_by FK "users.id (працівник)"
        timestamptz cancelled_at
    }
    payments {
        bigint id PK
        bigint reservation_id FK, UK
        payment_provider provider "wayforpay | monobank | liqpay"
        text external_id "UK разом з provider"
        text checkout_url
        integer amount_kop
        integer commission_kop "10%, мін. 5 грн"
        char currency "UAH"
        payment_status status "pending | succeeded | failed | expired"
        timestamptz paid_at
        refund_status refund_status "NULL | pending | succeeded | failed"
        timestamptz refund_requested_at
        timestamptz refunded_at
        text refund_external_id
        text refund_error
        bigint payout_id FK "venue_payouts.id"
        jsonb webhook_payload "сирий останній вебхук"
        timestamptz webhook_received_at
        timestamptz created_at
        timestamptz updated_at
    }
    venue_payouts {
        bigint id PK
        bigint venue_id FK "UK разом з period_start"
        date period_start "понеділок"
        date period_end "наступний понеділок (не включно)"
        integer payments_count
        integer gross_kop
        integer commission_kop
        integer net_kop "gross - commission"
        payout_status status "pending | paid"
        timestamptz paid_at
        bigint paid_by FK "users.id (адмін)"
        text reference "номер платіжки"
        timestamptz created_at
    }
    donations {
        bigint id PK
        bigint offer_id FK, UK
        bigint venue_id FK "разом з offer_id -> offers(id, venue_id)"
        bigint fund_id FK "NULL поки ніхто не прийняв"
        integer quantity
        donation_status status "offered | accepted | expired"
        timestamptz pickup_until "до коли фонд може забрати"
        text note
        bigint created_by FK "users.id"
        bigint accepted_by FK "users.id"
        timestamptz created_at
        timestamptz accepted_at
    }
    brands {
        bigint id PK "ПІСЛЯ MVP"
        text name UK
        text logo_url
        timestamptz created_at
    }
    venue_invites {
        bigint id PK "ПІСЛЯ MVP"
        bigint venue_id FK
        text email
        venue_member_role role "manager | staff"
        text token_hash UK "sha256 від токена з листа"
        bigint invited_by FK "users.id"
        timestamptz expires_at
        timestamptz used_at
        bigint used_by FK "users.id"
        timestamptz created_at
    }
```

Посилання адміна (`verified_by`, `paid_by`) і авторів (`created_by`, `accepted_by`, `picked_up_by`) на `users` на діаграмі не намальовані, щоб вона лишалася читабельною. Усі вони є FK з `ON DELETE SET NULL`.

---

## 2. Таблиці

### 2.1 `users` — усі акаунти

Один акаунт має одну роль (`role`). Профіль покупця (ім'я, телефон) зберігається тут же. Гості в БД не потрапляють.

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| email | text | NOT NULL, UNIQUE; CHECK: нижній регістр і є `@` (бекенд робить `trim().toLowerCase()`) |
| password_hash | text | NOT NULL (bcrypt) |
| role | user_role | NOT NULL: `buyer`, `venue`, `fund`, `admin` |
| name | text | NOT NULL, 1–100 символів |
| phone | text | NULL; CHECK `^[+]?[0-9]{10,15}$` (бекенд нормалізує до `+380...`) |
| created_at, updated_at | timestamptz | NOT NULL DEFAULT now() |

Індекси: `users_email_uq (email)` UNIQUE — вхід і заборона дублікатів.
Адміна створює seed-скрипт. Реєстрація з `role = 'admin'` заборонена на бекенді. Рядок `users` також слугує «замком» для лімітів на користувача (§4.2, §4.0).

### 2.2 `venues` — точки (заклади)

Профіль точки, яку заклад реєструє сам. У каталозі видно лише `verified`. Закриту точку не видаляємо, а переводимо в `archived`. Адресу товару беремо звідси JOIN-ом.

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| name | text | NOT NULL, 1–100 |
| category | venue_category | NOT NULL: `cafe`, `bakery`, `shawarma`, `minimarket`, `other` (за ним працює фільтр «категорія», див. §6 п. 14) |
| address | text | NOT NULL |
| lat / lng | double precision | NOT NULL; CHECK −90..90 / −180..180 |
| phone | text | NOT NULL |
| opening_hours | text | NOT NULL, вільний текст «Пн–Пт 08:00–20:00» |
| photo_url | text | NULL |
| payout_iban | text | NULL; CHECK `^UA[0-9]{27}$`. Рахунок для щотижневої виплати. У sandbox можна не заповнювати |
| status | org_status | NOT NULL DEFAULT `pending` |
| reject_reason | text | CHECK: обов'язкове, коли `status = 'rejected'` |
| verified_at | timestamptz | CHECK: обов'язкове, коли `status = 'verified'` |
| verified_by | bigint | FK → users ON DELETE SET NULL |
| created_at, updated_at | timestamptz | NOT NULL |
| *brand_id* | *bigint* | *Після MVP: FK → brands ON DELETE SET NULL* |

Індекси: `venues_status_idx (status)` — черга адміна «pending». Індекс по `(lat, lng)` для 2–3 точок не потрібен, тож прибраний (див. §6).

### 2.3 `venue_members` — хто має доступ до точки

Зв'язок багато-до-багатьох між людьми й точками. У MVP UI працює за правилом «один акаунт = одна точка» (перевірка на бекенді), але схема вже підтримує мережі й працівників.

| Поле | Тип | Обмеження |
|---|---|---|
| user_id | bigint | FK → users ON DELETE CASCADE |
| venue_id | bigint | FK → venues ON DELETE CASCADE |
| role | venue_member_role | NOT NULL DEFAULT `owner` |
| created_at | timestamptz | NOT NULL |
| | | **PK (user_id, venue_id)** |

Індекси: PK покриває запит «точки користувача». `venue_members_venue_idx (venue_id)` — запит «хто працює на точці».
Правило «на точці завжди є хоч один owner»: owner створюється в тій самій транзакції, що й точка (§4.0). Видалення чи пониження останнього owner бекенд забороняє (у MVP такого UI немає).

### 2.4 `funds` — благодійні фонди

Профіль фонду. Модерацію адміном проходить так само, як точка (enum `org_status`). У MVP 1 акаунт = 1 фонд (`user_id UNIQUE`).

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| user_id | bigint | NOT NULL UNIQUE, FK → users ON DELETE RESTRICT |
| name, phone | text | NOT NULL |
| address, description | text | NULL |
| status, reject_reason, verified_at, verified_by | — | так само, як у venues, з тими самими CHECK |
| created_at, updated_at | timestamptz | NOT NULL |

Індекси: `funds_status_idx (status)`. UNIQUE на `user_id` дає індекс для запиту «мій фонд».

### 2.5 `offers` — товари

Конкретна позиція на сьогодні: «Круасан з шоколадом, 4 шт., до 21:00».

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK; також `UNIQUE (id, venue_id)` для складених FK |
| venue_id | bigint | NOT NULL, FK → venues ON DELETE RESTRICT |
| title | text | NOT NULL, 1–120 |
| description, photo_url | text | NULL |
| price_kop | integer | NOT NULL, > 0 |
| old_price_kop | integer | NOT NULL, > price_kop |
| qty_total | integer | NOT NULL, 1..999 |
| qty_left | integer | NOT NULL, CHECK `0 ≤ qty_left ≤ qty_total` (друга лінія захисту від овербукінгу) |
| pickup_until | timestamptz | NOT NULL, > created_at. Форма надсилає лише час «21:00», а момент часу будує SQL (§4.7) |
| status | offer_status | NOT NULL DEFAULT `active`; CHECK `status <> 'donated' OR qty_left = 0` |
| copied_from_offer_id | bigint | FK → offers ON DELETE SET NULL; **частковий UNIQUE**: товар копіюється не більше одного разу |
| created_by | bigint | FK → users ON DELETE SET NULL |
| created_at, updated_at | timestamptz | NOT NULL |

Броні, що очікують оплати, вже «тримають» кількість: її списано з `qty_left` у момент бронювання. «Продано все» означає `qty_left = 0`, окремого статусу для цього немає. Знижку 50–70% у БД не перевіряємо, це підказка у формі.
Редагувати можна назву, опис, фото, ціну (на вже створені броні вона не впливає, бо там знімок) і кількість — лише безпечним запитом із §4.7. `pickup_until` у MVP не редагується: якщо треба змінити час, товар знімають і створюють новий. Так броням не доводиться переносити `expires_at`.

Індекси:
- `offers_active_idx (pickup_until) WHERE status='active'` — каталог і cron.
- `offers_venue_created_idx (venue_id, created_at DESC)` — кабінет закладу і «повторити вчорашнє».
- `offers_copied_from_uq (copied_from_offer_id) WHERE copied_from_offer_id IS NOT NULL` — захист від подвійного кліку «повторити вчорашнє».

### 2.6 `reservations` — бронювання

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| offer_id, venue_id | bigint | NOT NULL; **складений FK (offer_id, venue_id) → offers(id, venue_id)** ON DELETE RESTRICT |
| buyer_id | bigint | NOT NULL, FK → users ON DELETE RESTRICT |
| quantity | integer | NOT NULL, 1..10 |
| code | char(4) | NOT NULL, CHECK `^[0-9]{4}$`. Генерується одразу під час бронювання, але **API віддає його покупцю лише в статусах `active`/`picked_up`** |
| status | reservation_status | NOT NULL DEFAULT `pending_payment` |
| unit_price_kop | integer | NOT NULL, > 0 — знімок ціни |
| total_kop | integer | NOT NULL, CHECK `= unit_price_kop * quantity` |
| pay_until | timestamptz | NOT NULL, CHECK `≤ expires_at`. Дедлайн оплати: `least(now() + 15 хв, pickup_until)` |
| expires_at | timestamptz | NOT NULL — копія `offers.pickup_until` |
| created_at | timestamptz | NOT NULL |
| paid_at | timestamptz | CHECK: NULL ⇔ статус `pending_payment` або `payment_failed` |
| picked_up_at / picked_up_by | timestamptz / bigint | CHECK: `picked_up_at` ⇔ `picked_up`; FK → users SET NULL |
| cancelled_at | timestamptz | CHECK: ⇔ `cancelled` |

Комісію перенесено в `payments`, бо тепер це властивість грошового руху. Ціна лишилася тут як частина замовлення.
Навіщо `venue_id`: код унікальний у межах точки, а частковий UNIQUE-індекс не може посилатися на іншу таблицю. Крім того, список броней закладу обходиться без JOIN. Складений FK гарантує, що точка броні збігається з точкою товару.

Індекси:
- `reservations_live_code_uq UNIQUE (venue_id, code) WHERE status IN ('pending_payment','active')` — код унікальний серед «живих» броней точки. Після оплати він не змінюється, тому видача не може натрапити на дубль.
- `reservations_buyer_idx (buyer_id, created_at DESC)` — «Мої бронювання».
- `reservations_venue_idx (venue_id, created_at DESC)` — список броней закладу.
- `reservations_offer_idx (offer_id)` — FK і перевірка «чи є живі броні на товар».
- `reservations_pay_idx (pay_until) WHERE status='pending_payment'` — cron таймауту оплати.
- `reservations_expire_idx (expires_at) WHERE status='active'` — cron «не прийшов».

### 2.7 `payments` — оплата броні (не залежить від провайдера)

Рівно один платіж на бронь (`reservation_id UNIQUE`). Створюється в тій самій транзакції, що й бронь. Повторна спроба оплатити після невдачі — це нова бронь. Повернення коштів (refund) у MVP лише повне, тому воно зберігається колонками тут, без окремої таблиці.

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| reservation_id | bigint | NOT NULL UNIQUE, FK → reservations ON DELETE RESTRICT |
| provider | payment_provider | NOT NULL: `wayforpay`, `monobank`, `liqpay` |
| external_id | text | NULL, поки невідомий. Для WayForPay це `orderReference` (генеруємо самі, наприклад `yizhak-<payments.id>`), для monobank — `invoiceId` з відповіді API. **UNIQUE (provider, external_id)** |
| checkout_url | text | NULL; сторінка оплати (кнопка «Оплатити» в «Моїх бронюваннях») |
| amount_kop | integer | NOT NULL, > 0 (= `reservations.total_kop`) |
| commission_kop | integer | NOT NULL, CHECK `0 ≤ commission ≤ amount`; `least(amount, max(500, round(amount × 0.10)))` — знімок на момент оплати |
| currency | char(3) | NOT NULL DEFAULT `UAH`, CHECK = `UAH` |
| status | payment_status | NOT NULL DEFAULT `pending` |
| paid_at | timestamptz | CHECK: ⇔ `status='succeeded'` |
| refund_status | refund_status | NULL — повернення не було. CHECK: не NULL лише для `succeeded` |
| refund_requested_at / refunded_at | timestamptz | `refunded_at` ⇔ `refund_status='succeeded'` |
| refund_external_id, refund_error | text | id повернення в провайдера / текст останньої помилки |
| payout_id | bigint | FK → venue_payouts ON DELETE RESTRICT. CHECK: лише для `succeeded` без повернення |
| webhook_payload | jsonb | сирий **останній** вебхук (для дебагу й спірних випадків) |
| webhook_received_at | timestamptz | |
| created_at, updated_at | timestamptz | NOT NULL |

Інваріант: **платіж `pending` ⇔ бронь `pending_payment`**. Обидва переходи з «очікування» (вебхук і cron) спершу змінюють платіж із `status='pending'`, а вже потім бронь. Тому залишок повертається рівно один раз, хоч би в якому порядку прийшли вебхук і cron.

Що робить бекенд, а не БД:
- **Перевірка підпису вебхука до будь-якого запиту в БД.** WayForPay: HMAC-MD5 полів відповіді з `merchantSecretKey`, і у відповідь треба віддати підписаний `accept`. monobank: ECDSA-підпис сирого тіла в заголовку `X-Sign`, публічний ключ береться з `/api/merchant/pubkey`. LiqPay: `signature = base64(sha1(private_key + data + private_key))`. Для monobank роут вебхука читає **сире тіло** (`express.raw`), бо будь-яке перетворення JSON ламає підпис.
- Звірка `amount` і валюти з вебхука з `payments.amount_kop`. Якщо не збігаються, лог + 400, стан не змінюється.
- Мапінг статусів провайдера на наші. Невдачею вважаються лише **фінальні** статуси (monobank: `failure`/`expired`; WayForPay: фінальна відмова чи прострочення — уточнити в документації). Проміжні (`processing`, `created`, `hold`) лише записуються в `webhook_payload`.
- Час життя інвойсу в провайдера ≤ `pay_until` (параметр терміну дії інвойсу; у monobank — `validity`).

Індекси:
- UNIQUE `(provider, external_id)` — пошук платежу за вебхуком і ідемпотентність.
- `payments_pending_idx (created_at) WHERE status='pending'` — моніторинг «завислих».
- `payments_refund_idx (refund_requested_at) WHERE refund_status IN ('pending','failed')` — воркер повернень і список проблемних для адміна.
- `payments_payout_idx (payout_id)` — деталізація виплати.

### 2.8 `venue_payouts` — щотижневі виплати закладам

Гроші покупця приходять на рахунок платформи. Раз на тиждень платформа перераховує закладу `сума − комісія`. Таблиця фіксує, що саме й за який період виплачено, а `payments.payout_id` гарантує, що жоден платіж не потрапить у дві виплати.

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| venue_id | bigint | NOT NULL, FK → venues ON DELETE RESTRICT |
| period_start / period_end | date | NOT NULL; понеділок і наступний понеділок за Києвом; CHECK end > start; **UNIQUE (venue_id, period_start)** |
| payments_count | integer | NOT NULL, > 0 |
| gross_kop / commission_kop / net_kop | integer | NOT NULL; CHECK `net = gross − commission`, `0 ≤ commission ≤ gross` |
| status | payout_status | NOT NULL DEFAULT `pending` (`pending` → `paid`) |
| paid_at / paid_by | timestamptz / bigint | `paid_at` ⇔ `paid`; `paid_by` FK → users SET NULL (адмін) |
| reference | text | номер платіжки або «sandbox» |
| created_at | timestamptz | NOT NULL |

У виплату йдуть платежі `succeeded` без повернення, чия бронь завершилась (`picked_up`, або `expired` — «не прийшов», див. §6 п. 6) до кінця періоду. Якщо пізніше підключити split у провайдера (гроші одразу йдуть закладу), таблиця просто стане звіркою з виписками провайдера, і переробляти нічого не доведеться.

Індекси: UNIQUE `(venue_id, period_start)` — «мої виплати» і захист від подвійного запуску. `venue_payouts_status_idx (status, period_start)` — список адміна «до виплати».

### 2.9 `donations` — передача залишків фонду

Заклад натискає «Віддати фонду» на непроданому товарі. Створюється `offered` без `fund_id`, і запис бачать усі підтверджені фонди. Перший, хто натисне «Прийняти», стає `fund_id`. Один товар передається лише раз (`UNIQUE (offer_id)`), разом з усіма залишками. Передати можна лише товар **без живих броней** (`pending_payment`/`active`).

| Поле | Тип | Обмеження |
|---|---|---|
| id | bigint identity | PK |
| offer_id, venue_id | bigint | NOT NULL; складений FK → offers(id, venue_id) ON DELETE RESTRICT; `UNIQUE (offer_id)` |
| fund_id | bigint | NULL, FK → funds ON DELETE RESTRICT |
| quantity | integer | NOT NULL, > 0 |
| status | donation_status | NOT NULL DEFAULT `offered` |
| pickup_until | timestamptz | NOT NULL, > created_at |
| note | text | NULL |
| created_by, accepted_by | bigint | FK → users ON DELETE SET NULL |
| created_at / accepted_at | timestamptz | CHECK: `accepted` ⇔ `fund_id` і `accepted_at` NOT NULL |

Індекси: `donations_open_idx (pickup_until) WHERE status='offered'` — стрічка фонду і cron; `donations_fund_idx`; `donations_venue_idx` — історія і лічильник «передано N порцій» (`SUM(quantity)` на льоту).

### 2.10 Після MVP (не створюємо в першій міграції)

- **`brands`** + `venues.brand_id` — мережі. Права й далі видаються через `venue_members` на кожну точку.
- **`venue_invites`** — запрошення працівників. У БД лише `token_hash`, сам токен іде в листі.
- За потреби: журнал `payment_events` (усі вебхуки, а не лише останній), частковий refund (окрема таблиця `refunds`), `venues.telegram_chat_id` для бота.

DDL для `brands` і `venue_invites` — у §5.3.

---

## 3. Статуси та переходи

### 3.1 `venues.status` (так само `funds.status`)

```mermaid
stateDiagram-v2
    [*] --> pending: реєстрація точки
    pending --> verified: адмін підтвердив (verified_at, verified_by)
    pending --> rejected: адмін відхилив (reject_reason)
    rejected --> verified: адмін підтвердив після виправлень
    verified --> archived: точка закрилась
    pending --> archived
    rejected --> archived
```

- У `pending`/`rejected` кабінет відкривається лише на профілі: товари додавати не можна, у каталозі точки не видно.
- Повторну перевірку після `rejected` адмін запускає вручну (переводить одразу у `verified`). Окремого UI «надіслати повторно» в MVP немає.
- Архівувати можна лише точку без живих броней. Її активні товари в тій самій транзакції переходять у `withdrawn`.

### 3.2 `offers.status`

```mermaid
stateDiagram-v2
    [*] --> active: заклад додав товар / «повторити вчорашнє»
    active --> withdrawn: заклад зняв товар
    active --> expired: cron, pickup_until минув
    active --> donated: «Віддати фонду» (немає живих броней)
    withdrawn --> donated
    expired --> donated
```

- `qty_left = 0` — це стан «розпродано», а не статус.
- Після `withdrawn` нові броні неможливі, а вже наявні (і ті, що очікують оплати) лишаються чинними. Повернення `withdrawn → active` у MVP немає: товар просто створюють заново.
- `donated` — кінцевий статус, `qty_left = 0` (тримає CHECK).

### 3.3 `reservations.status`

```mermaid
stateDiagram-v2
    [*] --> pending_payment: «Забронювати й оплатити» (qty списано, код прихований)
    pending_payment --> active: вебхук success (код показуємо)
    pending_payment --> payment_failed: вебхук failure або cron (pay_until минув), qty повертається
    active --> picked_up: заклад ввів код і видав
    active --> cancelled: покупець скасував, qty повертається, refund
    active --> expired: cron, не прийшов до expires_at, qty повертається, без refund
```

- `payment_failed`, `picked_up`, `cancelled` і `expired` — кінцеві статуси, усі вони звільняють код.
- Якщо «успіх» від провайдера прийшов **після** того, як бронь уже стала `payment_failed`, бронь не відновлюємо (кількість уже могли продати). Натомість платіж автоматично отримує `refund_status = 'pending'` (див. 3.4).
- Скасувати бронь у `pending_payment` покупець не може: вона або оплатиться, або згорить через ≤ 15 хв.

### 3.4 `payments.status` і `payments.refund_status`

```mermaid
stateDiagram-v2
    [*] --> pending: бронь створено, інвойс у провайдера
    pending --> succeeded: вебхук success
    pending --> failed: вебхук failure / помилка API під час створення інвойсу
    pending --> expired: cron, pay_until минув
    failed --> succeeded: пізній success, refund_status = pending
    expired --> succeeded: пізній success, refund_status = pending
```

```mermaid
stateDiagram-v2
    [*] --> none
    none --> pending: покупець скасував оплачену бронь / пізній success
    pending --> succeeded: провайдер підтвердив повернення (API або вебхук)
    pending --> failed: помилка API провайдера
    failed --> pending: адмін «повторити» / воркер повторює
```

`none` на діаграмі відповідає `refund_status IS NULL`. Повертається завжди вся сума `amount_kop`, комісію з повернутих платежів не беремо.

### 3.5 `venue_payouts.status`

```mermaid
stateDiagram-v2
    [*] --> pending: cron у понеділок створив виплату за минулий тиждень
    pending --> paid: адмін переказав кошти (reference, paid_by)
```

### 3.6 `donations.status`

```mermaid
stateDiagram-v2
    [*] --> offered: заклад натиснув «Віддати фонду»
    offered --> accepted: фонд прийняв (fund_id, accepted_at)
    offered --> expired: cron, ніхто не прийняв до pickup_until
```

---

## 4. Ключові запити

Усі запити параметризовані. Драйвер `pg` надсилає параметри **без типів**, тож PostgreSQL не завжди може вивести тип (наприклад, `$6 * $4` дає помилку `operator is not unique`). Тому в арифметиці й порівняннях з параметрами пишемо явні приведення: `$1::int`, `$1::float8`, `$1::timestamptz`.
У TS-коді давайте параметрам імена (`const [qty, offerId] = ...`), а не покладайтеся на номери `$n` з цього документа: у різних кроках вони різні.

Транзакції виконуються на одному клієнті з пулу:
`const c = await pool.connect(); try { await c.query('BEGIN'); ...; await c.query('COMMIT') } catch (e) { await c.query('ROLLBACK'); throw e } finally { c.release() }`.
**HTTP-запити до провайдера ніколи не робимо всередині транзакції.**

Усі запити нижче прогнані на PostgreSQL 16 через `PREPARE` без типів параметрів, тобто так само, як їх виконує `pg`.

### 4.0 Реєстрація точки, права, модерація

```sql
BEGIN;
SELECT 1 FROM users WHERE id = $1 FOR UPDATE;          -- серіалізує подвійний клік
-- перевірка: у користувача ще немає точки (SELECT ... FROM venue_members WHERE user_id = $1)
INSERT INTO venues (name, category, address, lat, lng, phone, opening_hours, photo_url)
VALUES ($1, $2, $3, $4::float8, $5::float8, $6, $7, $8)
RETURNING id;
INSERT INTO venue_members (user_id, venue_id, role) VALUES ($1, $2, 'owner');
COMMIT;
```

```sql
-- middleware: права на точку (на кожному запиті закладу)
SELECT m.role, v.status
FROM venue_members m
JOIN venues v ON v.id = m.venue_id
WHERE m.user_id = $1 AND m.venue_id = $2;
-- 0 рядків → 403; для товарів/броней вимагаємо v.status = 'verified'

-- адмін підтверджує (так само для funds)
UPDATE venues
SET status = 'verified', verified_at = now(), verified_by = $2, reject_reason = NULL
WHERE id = $1 AND status IN ('pending', 'rejected')
RETURNING id;
```

### 4.1 Каталог поруч (гаверсинус) + пошук і фільтри

`$1` lat, `$2` lng, `$3` радіус у км (1/3/5), `$4` категорія або NULL, `$5` максимальна ціна в копійках або NULL, `$6` текст пошуку або NULL.

```sql
SELECT o.id, o.title, o.photo_url, o.price_kop, o.old_price_kop, o.qty_left, o.pickup_until,
       v.id AS venue_id, v.name AS venue_name, v.category, v.address, v.lat, v.lng,
       round(d.distance_km::numeric, 2)::float8 AS distance_km
FROM offers o
JOIN venues v ON v.id = o.venue_id AND v.status = 'verified'
CROSS JOIN LATERAL (
  SELECT 2 * 6371 * asin(least(1, sqrt(
           power(sin(radians(v.lat - $1::float8) / 2), 2)
         + cos(radians($1::float8)) * cos(radians(v.lat))
         * power(sin(radians(v.lng - $2::float8) / 2), 2)))) AS distance_km
) d
WHERE o.status = 'active'
  AND o.qty_left > 0
  AND o.pickup_until > now()
  AND d.distance_km <= $3::float8
  AND ($4::venue_category IS NULL OR v.category = $4::venue_category)
  AND ($5::int IS NULL OR o.price_kop <= $5::int)
  AND ($6::text IS NULL OR o.title ILIKE '%' || $6::text || '%')
ORDER BY d.distance_km, o.pickup_until
LIMIT 50;
```

- `least(1, ...)` захищає `asin` від значення 1.0000000002, яке може дати похибка float. `::float8` наприкінці потрібен, щоб `pg` повернув число, а не рядок.
- У `$6` бекенд екранує `%`, `_` і `\`. Якщо геолокацію не дозволено, фронтенд передає центр міста.
- Картка товару — той самий SELECT з `WHERE o.id = $1`, без фільтрів відстані (плюс `v.phone`, `v.opening_hours`).

### 4.2 «Забронювати й оплатити»

**Транзакція 1 — бронь + платіж (у БД, швидко):**

```sql
BEGIN;

-- 0) серіалізуємо запити одного покупця й рахуємо живі броні (ліміт, наприклад, 3)
SELECT 1 FROM users WHERE id = $1 FOR UPDATE;
SELECT count(*)::int AS live FROM reservations
WHERE buyer_id = $1 AND status IN ('pending_payment', 'active');

-- 1) атомарно списати залишок ($1 qty, $2 offer_id). 0 рядків → ROLLBACK, 409
UPDATE offers o
SET qty_left = o.qty_left - $1::int
FROM venues v
WHERE o.id = $2
  AND o.qty_left >= $1::int
  AND o.status = 'active'
  AND o.pickup_until > now()
  AND v.id = o.venue_id
  AND v.status = 'verified'
RETURNING o.id, o.venue_id, o.price_kop, o.pickup_until;

-- 2) бронь з випадковим кодом ($5 = String(crypto.randomInt(0, 10000)).padStart(4, '0'),
--    $6 = price_kop, $7 = pickup_until з кроку 1).
--    0 рядків → код зайнятий: новий код і повтор кроку 2 (до 5 спроб, далі ROLLBACK)
INSERT INTO reservations
  (offer_id, venue_id, buyer_id, quantity, code, unit_price_kop, total_kop, pay_until, expires_at)
VALUES ($1, $2, $3, $4::int, $5, $6::int, $6::int * $4::int,
        least(now() + interval '15 minutes', $7::timestamptz), $7::timestamptz)
ON CONFLICT (venue_id, code) WHERE status IN ('pending_payment', 'active') DO NOTHING
RETURNING id, total_kop, pay_until;

-- 3) платіж ($4 = total_kop). Комісія 10%, мін. 5 грн, але не більше суми
INSERT INTO payments (reservation_id, provider, external_id, amount_kop, commission_kop)
VALUES ($1, $2, $3, $4::int, least($4::int, greatest(500, round($4::int * 0.10)::int)))
RETURNING id, amount_kop, commission_kop;

COMMIT;
```

**Поза транзакцією — створити інвойс у провайдера**, а потім зберегти його id і посилання:

```sql
UPDATE payments
SET external_id = coalesce(external_id, $2), checkout_url = $3
WHERE id = $1 AND status = 'pending'
RETURNING id;
```

Для WayForPay `external_id` генеруємо самі (`yizhak-<payments.id>`), а форма оплати будується на фронтенді з підписом від бекенду. Для monobank `invoiceId` і `pageUrl` приходять у відповіді `invoice/create`. Якщо API провайдера відповів помилкою, виконуємо запит невдачі з §4.3 за `payments.id`: бронь стане `payment_failed`, залишок повернеться.

### 4.3 Вебхук провайдера (ідемпотентно)

Бекенд перевіряє підпис і суму, **потім** відкриває транзакцію. Перший запит записує payload і **блокує рядок платежу** (порядок `payments → reservations → offers`):

```sql
BEGIN;
-- $1 provider, $2 external_id, $3 сирий JSON. 0 рядків → невідомий інвойс: лог, 200
UPDATE payments
SET webhook_payload = $3::jsonb, webhook_received_at = now()
WHERE provider = $1::payment_provider AND external_id = $2
RETURNING id, reservation_id, status, amount_kop, refund_status;
```

Далі залежно від події провайдера (`$1` = `payments.id` з попереднього кроку):

**Успіх:**

```sql
WITH p AS (
  UPDATE payments SET status = 'succeeded', paid_at = now()
  WHERE id = $1 AND status = 'pending'
  RETURNING reservation_id
)
UPDATE reservations r
SET status = 'active', paid_at = now()
FROM p
WHERE r.id = p.reservation_id AND r.status = 'pending_payment'
RETURNING r.id, r.code;
-- 1 рядок → бронь активна, код показуємо покупцю (і, за бажанням, повідомлення закладу)
```

Якщо 0 рядків, це або повторна доставка (платіж уже `succeeded`, нічого не робимо), або **пізній успіх** після таймауту чи невдачі:

```sql
UPDATE payments
SET status = 'succeeded', paid_at = now(),
    refund_status = 'pending', refund_requested_at = now()
WHERE id = $1 AND status IN ('failed', 'expired')
RETURNING id, amount_kop;
-- 1 рядок → гроші списані, а бронь уже згоріла: автоповернення (воркер §4.6)
```

**Невдача (лише фінальний статус):**

```sql
WITH p AS (
  UPDATE payments SET status = 'failed'
  WHERE id = $1 AND status = 'pending'
  RETURNING reservation_id
), r AS (
  UPDATE reservations SET status = 'payment_failed'
  FROM p
  WHERE reservations.id = p.reservation_id AND reservations.status = 'pending_payment'
  RETURNING offer_id, quantity
)
UPDATE offers o
SET qty_left = o.qty_left + r.quantity
FROM r
WHERE o.id = r.offer_id
RETURNING o.id, o.qty_left;
-- повторна доставка → 0 рядків, залишок не повертається вдруге
```

**Підтвердження повернення** (monobank `reversed`, WayForPay `Refunded`):

```sql
UPDATE payments
SET refund_status = 'succeeded', refunded_at = now(), refund_external_id = $2, refund_error = NULL
WHERE id = $1 AND refund_status IN ('pending', 'failed')
RETURNING id;
```

```sql
COMMIT;   -- і відповідаємо провайдеру 200 (WayForPay — підписаним accept)
```

Повторна доставка вебхука, вебхуки не в тому порядку (monobank прямо попереджає, що порядок не гарантований) і гонка з cron безпечні. Кожен перехід — це `UPDATE ... WHERE status = 'очікуваний'`, а рядок платежу заблоковано першим кроком, тож друга транзакція чекає й бачить уже новий стан.

### 4.4 Видача за кодом (лише оплачені броні)

```sql
-- крок 1: працівник вводить код ($1 venue_id, $2 code, $3 user_id працівника)
SELECT r.id, r.quantity, r.total_kop, r.expires_at, u.name AS buyer_name, o.title
FROM reservations r
JOIN venue_members m ON m.venue_id = r.venue_id AND m.user_id = $3
JOIN users  u ON u.id = r.buyer_id
JOIN offers o ON o.id = r.offer_id
WHERE r.venue_id = $1
  AND r.code = $2
  AND r.status = 'active'
  AND r.expires_at > now();

-- крок 2: «Видати» ($1 reservation_id, $2 venue_id, $3 user_id). Подвійне натискання → 0 рядків
UPDATE reservations r
SET status = 'picked_up', picked_up_at = now(), picked_up_by = $3
WHERE r.id = $1
  AND r.venue_id = $2
  AND r.status = 'active'
  AND r.expires_at > now()
  AND EXISTS (SELECT 1 FROM venue_members m WHERE m.venue_id = r.venue_id AND m.user_id = $3)
RETURNING r.id, r.quantity, r.total_kop;
```

Оплата вже пройшла онлайн, тож працівник лише звіряє ім'я та кількість. Броні в `pending_payment` за кодом не знаходяться.
Список броней закладу: `... WHERE r.venue_id = $1 AND r.status <> 'payment_failed' ORDER BY r.created_at DESC LIMIT 100` (JOIN users для імені, JOIN offers для назви).
«Мої бронювання»: `WHERE r.buyer_id = $1`. Для `pending_payment` показуємо кнопку «Оплатити» (`payments.checkout_url`) і зворотний відлік до `pay_until`. Код показуємо лише для `active`/`picked_up`.

### 4.5 Скасування оплаченої броні покупцем → refund

```sql
BEGIN;
-- спершу блокуємо платіж (той самий порядок, що й у вебхуку)
SELECT p.id
FROM payments p
JOIN reservations r ON r.id = p.reservation_id
WHERE r.id = $1 AND r.buyer_id = $2
FOR UPDATE OF p;

WITH r AS (
  UPDATE reservations
  SET status = 'cancelled', cancelled_at = now()
  WHERE id = $1 AND buyer_id = $2 AND status = 'active' AND expires_at > now()
  RETURNING id, offer_id, quantity
), p AS (
  UPDATE payments
  SET refund_status = 'pending', refund_requested_at = now()
  FROM r
  WHERE payments.reservation_id = r.id
    AND payments.status = 'succeeded'
    AND payments.refund_status IS NULL
  RETURNING payments.id, payments.provider, payments.external_id, payments.amount_kop
), o AS (
  UPDATE offers SET qty_left = offers.qty_left + r.quantity
  FROM r
  WHERE offers.id = r.offer_id
  RETURNING offers.id
)
SELECT p.id AS payment_id, p.provider, p.external_id, p.amount_kop FROM p;
-- 1 рядок → після COMMIT одразу викликаємо refund у провайдера (§4.6); 0 рядків → 409
COMMIT;
```

Одним запитом бронь стає `cancelled`, залишок повертається в товар, а платіж отримує `refund_status = 'pending'`.

### 4.6 Повернення коштів (воркер)

Після скасування бекенд одразу викликає API повернення (monobank `POST /api/merchant/invoice/cancel`, WayForPay `REFUND`, LiqPay `refund`). Cron щохвилини підхоплює ті, що лишилися в `pending` (впав сервер, таймаут):

```sql
SELECT id, provider, external_id, amount_kop
FROM payments
WHERE refund_status = 'pending' AND refund_requested_at < now() - interval '1 minute'
ORDER BY refund_requested_at
LIMIT 20;
```

```sql
-- успіх (те саме робить вебхук підтвердження; повтор → 0 рядків)
UPDATE payments
SET refund_status = 'succeeded', refunded_at = now(), refund_external_id = $2, refund_error = NULL
WHERE id = $1 AND refund_status IN ('pending', 'failed')
RETURNING id;

-- помилка: адмін бачить список failed і може повторити
UPDATE payments SET refund_status = 'failed', refund_error = $2
WHERE id = $1 AND refund_status = 'pending'
RETURNING id;

-- «Повторити» (адмін)
UPDATE payments SET refund_status = 'pending', refund_requested_at = now()
WHERE id = $1 AND refund_status = 'failed';
```

Ідентифікатором запиту на повернення беремо `payments.id` (monobank `extRef`), щоб повторний виклик після збою не повернув гроші двічі. Якщо провайдер відповідає «вже повернено», вважаємо це успіхом. У тестовому режимі WayForPay платежі й так автоматично повертаються приблизно через 15 хв, тож така відповідь там очікувана.

### 4.7 Товари: створення з «до 21:00», кількість, «повторити вчорашнє»

```sql
-- створення: $8 = '21:00' (лише час із форми). 0 рядків → час уже минув → 400
INSERT INTO offers (venue_id, title, description, photo_url, price_kop, old_price_kop,
                    qty_total, qty_left, pickup_until, created_by)
SELECT $1, $2, $3, $4, $5::int, $6::int, $7::int, $7::int, t.pickup_until, $9
FROM (SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') + $8::time)
               AT TIME ZONE 'Europe/Kyiv' AS pickup_until) t
WHERE t.pickup_until > now()
RETURNING id, pickup_until;
```

У UI `pg` повертає `Date` (UTC), а фронтенд форматує його з `timeZone: 'Europe/Kyiv'`.

```sql
-- безпечна зміна кількості: заброньоване/продане = qty_total - qty_left
-- ($1 offer_id, $2 venue_id, $3 нова qty_total). 0 рядків → 409 «вже заброньовано більше»
UPDATE offers
SET qty_total = $3::int,
    qty_left  = qty_left + ($3::int - qty_total)
WHERE id = $1
  AND venue_id = $2
  AND status IN ('active', 'withdrawn')
  AND qty_left + ($3::int - qty_total) >= 0
RETURNING id, qty_total, qty_left;
```

```sql
-- «повторити вчорашнє» ($1 venue_id, $2 user_id). Подвійний клік → другий раз 0 рядків.
-- +1 день рахуємо в київському часі, щоб «21:00» не з'їхало в ніч переходу на літній/зимовий час
INSERT INTO offers (venue_id, title, description, photo_url, price_kop, old_price_kop,
                    qty_total, qty_left, pickup_until, copied_from_offer_id, created_by)
SELECT o.venue_id, o.title, o.description, o.photo_url, o.price_kop, o.old_price_kop,
       o.qty_total, o.qty_total,
       ((o.pickup_until AT TIME ZONE 'Europe/Kyiv') + interval '1 day') AT TIME ZONE 'Europe/Kyiv',
       o.id, $2
FROM offers o
WHERE o.venue_id = $1
  AND o.created_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') - interval '1 day') AT TIME ZONE 'Europe/Kyiv'
  AND o.created_at <   date_trunc('day', now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv'
  AND o.status <> 'withdrawn'
  AND ((o.pickup_until AT TIME ZONE 'Europe/Kyiv') + interval '1 day') AT TIME ZONE 'Europe/Kyiv' > now()
  AND NOT EXISTS (SELECT 1 FROM offers c WHERE c.copied_from_offer_id = o.id)
ON CONFLICT (copied_from_offer_id) WHERE copied_from_offer_id IS NOT NULL DO NOTHING
RETURNING id, title, pickup_until;
```

### 4.8 Cron (node-cron, щохвилини)

Кожен запит виконується окремою командою (autocommit). Усі запити ідемпотентні.

```sql
-- 1) таймаут оплати: платежі → броні → товари (той самий порядок блокувань, що й у вебхуку)
WITH p AS (
  UPDATE payments p
  SET status = 'expired'
  FROM reservations r
  WHERE r.id = p.reservation_id
    AND p.status = 'pending'
    AND r.status = 'pending_payment'
    AND r.pay_until <= now()
  RETURNING p.reservation_id
), r AS (
  UPDATE reservations SET status = 'payment_failed'
  FROM p
  WHERE reservations.id = p.reservation_id AND reservations.status = 'pending_payment'
  RETURNING offer_id, quantity
), per_offer AS (
  SELECT offer_id, sum(quantity)::int AS qty FROM r GROUP BY offer_id
)
UPDATE offers o
SET qty_left = o.qty_left + po.qty
FROM per_offer po
WHERE o.id = po.offer_id;
```

```sql
-- 2) оплачені, але не забрані броні + прострочені товари + неприйняті передачі
WITH expired AS (
  UPDATE reservations
  SET status = 'expired'
  WHERE status = 'active' AND expires_at <= now()
  RETURNING offer_id, quantity
), per_offer AS (
  SELECT offer_id, sum(quantity)::int AS qty FROM expired GROUP BY offer_id
)
UPDATE offers o
SET qty_left = o.qty_left + po.qty
FROM per_offer po
WHERE o.id = po.offer_id;

UPDATE offers SET status = 'expired'
WHERE status = 'active' AND pickup_until <= now();

UPDATE donations SET status = 'expired'
WHERE status = 'offered' AND pickup_until <= now();
```

Каталог, бронювання й видача все одно перевіряють час (`pickup_until > now()`, `expires_at > now()`), тому хвилинна затримка cron нічого не ламає.

### 4.9 Щотижнева виплата закладам (cron, понеділок, наприклад 03:00 за Києвом)

```sql
WITH bounds AS (
  SELECT (date_trunc('week', now() AT TIME ZONE 'Europe/Kyiv') - interval '7 days')::date AS ps,
          date_trunc('week', now() AT TIME ZONE 'Europe/Kyiv')::date                     AS pe
), eligible AS (
  SELECT p.id, r.venue_id, p.amount_kop, p.commission_kop
  FROM payments p
  JOIN reservations r ON r.id = p.reservation_id
  CROSS JOIN bounds b
  WHERE p.status = 'succeeded'
    AND p.refund_status IS NULL
    AND p.payout_id IS NULL
    AND r.status IN ('picked_up', 'expired')
    AND coalesce(r.picked_up_at, r.expires_at) < b.pe::timestamp AT TIME ZONE 'Europe/Kyiv'
  FOR UPDATE OF p
), po AS (
  INSERT INTO venue_payouts (venue_id, period_start, period_end, payments_count,
                             gross_kop, commission_kop, net_kop)
  SELECT e.venue_id, b.ps, b.pe, count(*),
         sum(e.amount_kop), sum(e.commission_kop), sum(e.amount_kop) - sum(e.commission_kop)
  FROM eligible e CROSS JOIN bounds b
  GROUP BY e.venue_id, b.ps, b.pe
  ON CONFLICT (venue_id, period_start) DO NOTHING
  RETURNING id, venue_id
)
UPDATE payments p
SET payout_id = po.id
FROM eligible e
JOIN po ON po.venue_id = e.venue_id
WHERE p.id = e.id
RETURNING p.id, p.payout_id;
```

Запит створює по одній виплаті на заклад за минулий тиждень і прив'язує до неї платежі. Повторний запуск нічого не дублює (`ON CONFLICT` + `payout_id IS NULL`). Якщо платіж запізнився і в старий тиждень не потрапив, його підбере виплата наступного тижня.

```sql
-- адмін позначає виплату здійсненою
UPDATE venue_payouts
SET status = 'paid', paid_at = now(), paid_by = $2, reference = $3
WHERE id = $1 AND status = 'pending'
RETURNING id, net_kop;
```

### 4.10 «Віддати фонду» і прийняття фондом

```sql
BEGIN;
-- окремим запитом блокуємо товар: наступний запит отримає новий знімок
-- і побачить бронь, якщо її щойно закомітили паралельно
SELECT 1 FROM offers WHERE id = $1 FOR UPDATE;

-- $1 offer_id, $2 user_id, $3 pickup_until для фонду
WITH o AS (
  SELECT id, venue_id, qty_left
  FROM offers
  WHERE id = $1
    AND status IN ('active', 'withdrawn', 'expired')
    AND qty_left > 0
    AND EXISTS (SELECT 1 FROM venue_members m
                WHERE m.venue_id = offers.venue_id AND m.user_id = $2)
    AND NOT EXISTS (SELECT 1 FROM reservations r
                    WHERE r.offer_id = offers.id AND r.status IN ('pending_payment', 'active'))
  FOR UPDATE
), upd AS (
  UPDATE offers SET qty_left = 0, status = 'donated'
  FROM o WHERE offers.id = o.id
  RETURNING offers.id
)
INSERT INTO donations (offer_id, venue_id, quantity, pickup_until, created_by)
SELECT o.id, o.venue_id, o.qty_left, $3::timestamptz, $2
FROM o JOIN upd ON upd.id = o.id
RETURNING id, quantity;
COMMIT;
```

```sql
-- фонд приймає ($1 donation_id, $2 user_id); «хто перший» вирішує умова status = 'offered'
UPDATE donations d
SET status = 'accepted', fund_id = f.id, accepted_by = $2, accepted_at = now()
FROM funds f
WHERE d.id = $1
  AND d.status = 'offered'
  AND d.pickup_until > now()
  AND f.user_id = $2
  AND f.status = 'verified'
RETURNING d.id, d.quantity;

-- лічильник «передано N порцій»
SELECT coalesce(sum(quantity), 0)::int AS donated_portions
FROM donations WHERE status = 'accepted' AND venue_id = $1;
```

---

## 5. Перша міграція (DDL)

**Підключення на Neon.** Тримаємо дві змінні:
- `DATABASE_URL` — pooled-рядок (хост із `-pooler`), для застосунку;
- `DATABASE_URL_UNPOOLED` — пряме підключення, для `node-pg-migrate` і seed-скрипта.

Через PgBouncer у transaction mode сесійний `pg_advisory_lock` (його бере node-pg-migrate) і `SET` на рівні сесії не гарантуються. Тому міграції йдуть лише через пряме підключення, наприклад:
`"migrate": "node-pg-migrate -d DATABASE_URL_UNPOOLED -m migrations"`.

**Формат — SQL-файл.** Він не потребує ts-node і не змушує вставляти SQL у шаблонний рядок: `npx node-pg-migrate create init --migration-file-language sql`. Секції в ньому позначаються коментарями `-- Up Migration` і `-- Down Migration`. node-pg-migrate за замовчуванням виконує міграцію в транзакції.

**Майбутні зміни ENUM.** `ALTER TYPE ... ADD VALUE` у транзакції дозволений (PG ≥ 12), але нове значення не можна використати в **тій самій** транзакції, наприклад в UPDATE чи в індексі з `WHERE`. Тому значення додаємо окремою міграцією, а використовуємо в наступній (або викликаємо `pgm.noTransaction()`). Видалити значення з ENUM неможливо, тож down для такої міграції лишаємо порожнім з коментарем.

Файл `migrations/1765360000000_init.sql`:

### 5.1 Up Migration

```sql
-- Up Migration
-- ============ Типи ============
CREATE TYPE user_role           AS ENUM ('buyer', 'venue', 'fund', 'admin');
CREATE TYPE org_status          AS ENUM ('pending', 'verified', 'rejected', 'archived');
CREATE TYPE venue_category      AS ENUM ('cafe', 'bakery', 'shawarma', 'minimarket', 'other');
CREATE TYPE venue_member_role   AS ENUM ('owner', 'manager', 'staff');
CREATE TYPE offer_status        AS ENUM ('active', 'withdrawn', 'expired', 'donated');
CREATE TYPE reservation_status  AS ENUM ('pending_payment', 'payment_failed', 'active',
                                         'picked_up', 'cancelled', 'expired');
CREATE TYPE payment_provider    AS ENUM ('wayforpay', 'monobank', 'liqpay');
CREATE TYPE payment_status      AS ENUM ('pending', 'succeeded', 'failed', 'expired');
CREATE TYPE refund_status       AS ENUM ('pending', 'succeeded', 'failed');
CREATE TYPE payout_status       AS ENUM ('pending', 'paid');
CREATE TYPE donation_status     AS ENUM ('offered', 'accepted', 'expired');

-- ============ users ============
CREATE TABLE users (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email          text        NOT NULL,
  password_hash  text        NOT NULL,
  role           user_role   NOT NULL,
  name           text        NOT NULL,
  phone          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format_chk CHECK (email = lower(email) AND email LIKE '%_@_%'),
  CONSTRAINT users_name_chk         CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT users_phone_chk        CHECK (phone IS NULL OR phone ~ '^[+]?[0-9]{10,15}$')
);
CREATE UNIQUE INDEX users_email_uq ON users (email);

-- ============ venues ============
CREATE TABLE venues (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text             NOT NULL,
  category       venue_category   NOT NULL,
  address        text             NOT NULL,
  lat            double precision NOT NULL,
  lng            double precision NOT NULL,
  phone          text             NOT NULL,
  opening_hours  text             NOT NULL,
  photo_url      text,
  payout_iban    text,
  status         org_status       NOT NULL DEFAULT 'pending',
  reject_reason  text,
  verified_at    timestamptz,
  verified_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT venues_lat_chk      CHECK (lat BETWEEN -90 AND 90),
  CONSTRAINT venues_lng_chk      CHECK (lng BETWEEN -180 AND 180),
  CONSTRAINT venues_name_chk     CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT venues_iban_chk     CHECK (payout_iban IS NULL OR payout_iban ~ '^UA[0-9]{27}$'),
  CONSTRAINT venues_rejected_chk CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CONSTRAINT venues_verified_chk CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE INDEX venues_status_idx ON venues (status);

-- ============ venue_members ============
CREATE TABLE venue_members (
  user_id     bigint NOT NULL REFERENCES users (id)  ON DELETE CASCADE,
  venue_id    bigint NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  role        venue_member_role NOT NULL DEFAULT 'owner',
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);
CREATE INDEX venue_members_venue_idx ON venue_members (venue_id);

-- ============ funds ============
CREATE TABLE funds (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        bigint NOT NULL UNIQUE REFERENCES users (id) ON DELETE RESTRICT,
  name           text        NOT NULL,
  address        text,
  phone          text        NOT NULL,
  description    text,
  status         org_status  NOT NULL DEFAULT 'pending',
  reject_reason  text,
  verified_at    timestamptz,
  verified_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT funds_rejected_chk CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CONSTRAINT funds_verified_chk CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE INDEX funds_status_idx ON funds (status);

-- ============ offers ============
CREATE TABLE offers (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id             bigint NOT NULL REFERENCES venues (id) ON DELETE RESTRICT,
  title                text         NOT NULL,
  description          text,
  photo_url            text,
  price_kop            integer      NOT NULL,
  old_price_kop        integer      NOT NULL,
  qty_total            integer      NOT NULL,
  qty_left             integer      NOT NULL,
  pickup_until         timestamptz  NOT NULL,
  status               offer_status NOT NULL DEFAULT 'active',
  copied_from_offer_id bigint REFERENCES offers (id) ON DELETE SET NULL,
  created_by           bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  updated_at           timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT offers_id_venue_uq   UNIQUE (id, venue_id),
  CONSTRAINT offers_title_chk     CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT offers_price_chk     CHECK (price_kop > 0 AND old_price_kop > price_kop),
  CONSTRAINT offers_qty_total_chk CHECK (qty_total BETWEEN 1 AND 999),
  CONSTRAINT offers_qty_left_chk  CHECK (qty_left BETWEEN 0 AND qty_total),
  CONSTRAINT offers_donated_chk   CHECK (status <> 'donated' OR qty_left = 0),
  CONSTRAINT offers_pickup_chk    CHECK (pickup_until > created_at)
);
CREATE INDEX offers_active_idx        ON offers (pickup_until) WHERE status = 'active';
CREATE INDEX offers_venue_created_idx ON offers (venue_id, created_at DESC);
-- «повторити вчорашнє»: один товар копіюється не більше одного разу (захист від подвійного кліку)
CREATE UNIQUE INDEX offers_copied_from_uq ON offers (copied_from_offer_id)
  WHERE copied_from_offer_id IS NOT NULL;

-- ============ reservations ============
CREATE TABLE reservations (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id           bigint NOT NULL,
  venue_id           bigint NOT NULL,
  buyer_id           bigint NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  quantity           integer            NOT NULL,
  code               char(4)            NOT NULL,
  status             reservation_status NOT NULL DEFAULT 'pending_payment',
  unit_price_kop     integer            NOT NULL,
  total_kop          integer            NOT NULL,
  pay_until          timestamptz        NOT NULL,
  expires_at         timestamptz        NOT NULL,
  created_at         timestamptz        NOT NULL DEFAULT now(),
  paid_at            timestamptz,
  picked_up_at       timestamptz,
  picked_up_by       bigint REFERENCES users (id) ON DELETE SET NULL,
  cancelled_at       timestamptz,
  CONSTRAINT reservations_offer_venue_fk FOREIGN KEY (offer_id, venue_id)
    REFERENCES offers (id, venue_id) ON DELETE RESTRICT,
  CONSTRAINT reservations_qty_chk   CHECK (quantity BETWEEN 1 AND 10),
  CONSTRAINT reservations_code_chk  CHECK (code ~ '^[0-9]{4}$'),
  CONSTRAINT reservations_money_chk CHECK (unit_price_kop > 0 AND total_kop = unit_price_kop * quantity),
  CONSTRAINT reservations_deadline_chk  CHECK (pay_until <= expires_at),
  CONSTRAINT reservations_paid_chk      CHECK ((status IN ('pending_payment', 'payment_failed')) = (paid_at IS NULL)),
  CONSTRAINT reservations_picked_chk    CHECK ((status = 'picked_up') = (picked_up_at IS NOT NULL)),
  CONSTRAINT reservations_cancelled_chk CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
-- код унікальний серед «живих» (очікує оплати або оплачена) броней однієї точки
CREATE UNIQUE INDEX reservations_live_code_uq ON reservations (venue_id, code)
  WHERE status IN ('pending_payment', 'active');
CREATE INDEX reservations_buyer_idx    ON reservations (buyer_id, created_at DESC);
CREATE INDEX reservations_venue_idx    ON reservations (venue_id, created_at DESC);
CREATE INDEX reservations_offer_idx    ON reservations (offer_id);
CREATE INDEX reservations_pay_idx      ON reservations (pay_until)  WHERE status = 'pending_payment';
CREATE INDEX reservations_expire_idx   ON reservations (expires_at) WHERE status = 'active';

-- ============ venue_payouts ============
CREATE TABLE venue_payouts (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id        bigint NOT NULL REFERENCES venues (id) ON DELETE RESTRICT,
  period_start    date          NOT NULL,
  period_end      date          NOT NULL,
  payments_count  integer       NOT NULL,
  gross_kop       integer       NOT NULL,
  commission_kop  integer       NOT NULL,
  net_kop         integer       NOT NULL,
  status          payout_status NOT NULL DEFAULT 'pending',
  paid_at         timestamptz,
  paid_by         bigint REFERENCES users (id) ON DELETE SET NULL,
  reference       text,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT venue_payouts_period_uq  UNIQUE (venue_id, period_start),
  CONSTRAINT venue_payouts_period_chk CHECK (period_end > period_start),
  CONSTRAINT venue_payouts_money_chk  CHECK (payments_count > 0 AND gross_kop > 0
                                             AND commission_kop BETWEEN 0 AND gross_kop
                                             AND net_kop = gross_kop - commission_kop),
  CONSTRAINT venue_payouts_paid_chk   CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE INDEX venue_payouts_status_idx ON venue_payouts (status, period_start);

-- ============ payments ============
CREATE TABLE payments (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id       bigint NOT NULL UNIQUE REFERENCES reservations (id) ON DELETE RESTRICT,
  provider             payment_provider NOT NULL,
  external_id          text,
  checkout_url         text,
  amount_kop           integer        NOT NULL,
  commission_kop       integer        NOT NULL,
  currency             char(3)        NOT NULL DEFAULT 'UAH',
  status               payment_status NOT NULL DEFAULT 'pending',
  paid_at              timestamptz,
  refund_status        refund_status,
  refund_requested_at  timestamptz,
  refunded_at          timestamptz,
  refund_external_id   text,
  refund_error         text,
  payout_id            bigint REFERENCES venue_payouts (id) ON DELETE RESTRICT,
  webhook_payload      jsonb,
  webhook_received_at  timestamptz,
  created_at           timestamptz    NOT NULL DEFAULT now(),
  updated_at           timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT payments_external_uq    UNIQUE (provider, external_id),
  CONSTRAINT payments_currency_chk   CHECK (currency = 'UAH'),
  CONSTRAINT payments_money_chk      CHECK (amount_kop > 0 AND commission_kop BETWEEN 0 AND amount_kop),
  CONSTRAINT payments_paid_chk       CHECK ((status = 'succeeded') = (paid_at IS NOT NULL)),
  CONSTRAINT payments_refund_chk     CHECK (refund_status IS NULL
                                            OR (status = 'succeeded' AND refund_requested_at IS NOT NULL)),
  CONSTRAINT payments_refunded_chk   CHECK ((refund_status IS NOT DISTINCT FROM 'succeeded') = (refunded_at IS NOT NULL)),
  CONSTRAINT payments_payout_chk     CHECK (payout_id IS NULL OR (status = 'succeeded' AND refund_status IS NULL))
);
CREATE INDEX payments_pending_idx ON payments (created_at) WHERE status = 'pending';
CREATE INDEX payments_refund_idx  ON payments (refund_requested_at) WHERE refund_status IN ('pending', 'failed');
CREATE INDEX payments_payout_idx  ON payments (payout_id) WHERE payout_id IS NOT NULL;

-- ============ donations ============
CREATE TABLE donations (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id      bigint NOT NULL,
  venue_id      bigint NOT NULL,
  fund_id       bigint REFERENCES funds (id) ON DELETE RESTRICT,
  quantity      integer         NOT NULL,
  status        donation_status NOT NULL DEFAULT 'offered',
  pickup_until  timestamptz     NOT NULL,
  note          text,
  created_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  accepted_by   bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz     NOT NULL DEFAULT now(),
  accepted_at   timestamptz,
  CONSTRAINT donations_offer_venue_fk FOREIGN KEY (offer_id, venue_id)
    REFERENCES offers (id, venue_id) ON DELETE RESTRICT,
  CONSTRAINT donations_offer_uq   UNIQUE (offer_id),
  CONSTRAINT donations_qty_chk    CHECK (quantity > 0),
  CONSTRAINT donations_pickup_chk CHECK (pickup_until > created_at),
  CONSTRAINT donations_accept_chk CHECK ((status = 'accepted') = (fund_id IS NOT NULL AND accepted_at IS NOT NULL))
);
CREATE INDEX donations_open_idx  ON donations (pickup_until) WHERE status = 'offered';
CREATE INDEX donations_fund_idx  ON donations (fund_id, accepted_at DESC) WHERE fund_id IS NOT NULL;
CREATE INDEX donations_venue_idx ON donations (venue_id, created_at DESC);

-- ============ updated_at ============
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER users_set_updated_at    BEFORE UPDATE ON users    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER venues_set_updated_at   BEFORE UPDATE ON venues   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER funds_set_updated_at    BEFORE UPDATE ON funds    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER offers_set_updated_at   BEFORE UPDATE ON offers   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER payments_set_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

### 5.2 Down Migration

```sql
-- Down Migration
DROP TABLE IF EXISTS donations, payments, venue_payouts, reservations, offers, funds, venue_members, venues, users;
DROP FUNCTION IF EXISTS set_updated_at();
DROP TYPE IF EXISTS donation_status, payout_status, refund_status, payment_status, payment_provider,
                    reservation_status, offer_status, venue_member_role, venue_category, org_status, user_role;
```

### 5.3 Після MVP (окрема майбутня міграція, зараз НЕ запускати)

```sql
CREATE TABLE brands (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text        NOT NULL UNIQUE,
  logo_url    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE venues ADD COLUMN brand_id bigint REFERENCES brands (id) ON DELETE SET NULL;
CREATE INDEX venues_brand_idx ON venues (brand_id) WHERE brand_id IS NOT NULL;

CREATE TABLE venue_invites (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id    bigint NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  email       text   NOT NULL,
  role        venue_member_role NOT NULL DEFAULT 'staff',
  token_hash  text   NOT NULL UNIQUE,
  invited_by  bigint REFERENCES users (id) ON DELETE SET NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  used_by     bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT venue_invites_role_chk CHECK (role <> 'owner')
);
CREATE INDEX venue_invites_venue_idx ON venue_invites (venue_id) WHERE used_at IS NULL;
```

Seed для демо (окремий скрипт через `DATABASE_URL_UNPOOLED`): 1 admin, 2–3 точки (`verified`, з owner у `venue_members`), 1 фонд (`verified`), кілька товарів з `pickup_until` на сьогоднішній вечір.

---

## 6. Свідомі рішення та компроміси

1. **Без ORM і без PostGIS.** Гаверсинус у SQL. Bounding-box-префільтр і індекс `(lat, lng)` прибрано: на 2–3 точках вони нічого не дають, а параметрів, у яких легко помилитися, менше. Якщо точок стане сотні, їх можна повернути без змін у таблицях.
2. **Атомарність бронювання — одним `UPDATE ... WHERE qty_left >= $1`** (row lock) плюс CHECK як страховка. Кількість «тримається» вже на етапі `pending_payment`, тож оплата не може пройти за товар, якого немає.
3. **Один платіж на бронь, refund колонками в `payments`.** Повторна оплата означає нову бронь, повернення лише повне. Окремі таблиці `refunds` і `payment_events` (журнал усіх вебхуків) свідомо відкладено: у MVP достатньо останнього payload у `jsonb`.
4. **Ідемпотентність без таблиці «оброблених подій».** Кожен перехід — це `UPDATE ... WHERE status = 'очікуваний'` після блокування рядка платежу. Повторний чи запізнілий вебхук дає 0 рядків. Підпис перевіряє бекенд до будь-якого запиту.
5. **Пізній успіх після таймауту — це автоповернення, а не відновлення броні**, бо кількість уже могли продати іншому. Час життя інвойсу в провайдера ставимо ≤ 15 хв, щоб такі випадки були рідкими.
6. **«Не прийшов» = без повернення коштів**, і заклад отримує гроші (їжу для покупця тримали). Таке правило треба погодити з командою і показати покупцю перед оплатою. Якщо вирішите інакше, cron №2 додатково ставитиме `refund_status = 'pending'`.
7. **Модель грошей: усе приходить платформі, виплата закладу раз на тиждень** (`venue_payouts`). Split у провайдерів вимагає підключених сабмерчантів (реальних ФОП/ТОВ із рахунками), а в sandbox для вигаданих закладів це недоступно або не задокументовано. Тому облік ведемо самі. У продакшні з провайдерним split таблиця стане звіркою, і схема не зміниться.
8. **Комісія 10% (мін. 5 грн, не більше суми) фіксується в платежі** в момент створення. Комісія еквайра провайдера в MVP не обліковується.
9. **Денормалізований `venue_id`** у reservations і donations, цілісність тримає складений FK. Адресу в товар не копіюємо.
10. **Порядок блокувань `users → payments → reservations → offers`** у всіх транзакціях. Перед «Віддати фонду» товар блокується окремим запитом (виправлення гонки з рецензії). Перед бронюванням і реєстрацією точки блокується рядок покупця (ліміти).
11. **Гроші в копійках, статуси — ENUM, `opening_hours` — текст**, «розпродано» = `qty_left = 0`. `pickup_until` у MVP не редагується, щоб не переносити `expires_at` у бронях.
12. **Нічого не видаляємо фізично**, FK на бізнес-дані — `RESTRICT`. Каскад тільки в `venue_members`.
13. **Ролі на двох рівнях:** `users.role` у JWT, `venue_members.role` — у БД на кожному запиті. Правила «1 акаунт = 1 точка» і «завжди є owner» тримає бекенд.
14. **Що з рецензії не прийнято або прийнято частково:**
    - Категорію лишаємо на **закладі** (`venues.category`). Фільтр «кав'ярня / пекарня / шаурма» відповідає продукту. Якщо в макетах фільтр за типом їжі, це одна колонка `offers.category` у наступній міграції. Треба уточнити з дизайнером.
    - Розділ про передачу фонду не спрощуємо до «без cron»: крок cron №3 — це один рядок і він уже є. Але в плані робіт передача фонду (Should) іде останньою.
    - Ліміт активних броней на покупця лишаємо в запиті, бо з онлайн-оплатою він захищає від «заблокувати весь залишок неоплаченими бронями». Без нього хтось може забрати всю кількість на 15 хв.
15. **Свідомо не зроблено:** скидання пароля, сесії в БД (JWT stateless), повнотекстовий пошук (`ILIKE`; потім `pg_trgm`), частковий refund, справжній split, Telegram-бот, відгуки, підписка. Улюблені заклади додано в Спринті 2: таблиця `favorite_venues (user_id, venue_id, created_at)`, PK `(user_id, venue_id)`, обидва FK `ON DELETE CASCADE`. Меню закладу додано в Спринті 2: таблиця `menu_items` (назва, опис, категорія, фото, `regular_price_kop`, `default_quantity`), `offers.menu_item_id` → `menu_items ON DELETE SET NULL`.

---

## 7. Провайдер оплати (sandbox): порівняння і рекомендація

Стан на 10.12.2026, за публічною документацією. Перед стартом розробки один із команди має за 30 хв перевірити ключові пункти на практиці.

| | **WayForPay** | **monobank acquiring** | **LiqPay** |
|---|---|---|---|
| Тестовий доступ без ФОП | **Так.** На офіційній сторінці «Тестові реквізити» опубліковано тестовий мерчант `test_merch_n1` і його секретний ключ. Реєстрація не потрібна | **Ймовірно так.** Тестове середовище «доступне всім клієнтам банку», термінал і дозвіл не потрібні. Токен береться на api.monobank.ua, тож потрібен особистий акаунт monobank. Про ФОП для тесту не сказано | **Невідомо.** Тестові ключі з префіксом `sandbox_` видаються «для кожного торговця», тобто потрібен акаунт магазину в LiqPay. Як отримати його без бізнесу, документація не каже |
| Тестові картки | 4111 1111 1111 1111, 5454 5454 5454 5454 (будь-який майбутній термін і CVV). Тестові платежі повертаються автоматично приблизно через 15 хв | Будь-яка картка, валідна за Луном | 4242424242424242 — успіх, 4000000000000002 — відмова тощо |
| Вебхук і підпис | `serviceUrl`, HMAC-MD5, треба відповісти підписаним `accept` | `webHookUrl`, ECDSA (`X-Sign`, ключ з `/api/merchant/pubkey`), до 3 повторів, порядок не гарантовано | `server_url`, `base64(sha1(private_key + data + private_key))` |
| Refund | API `REFUND` | `POST /api/merchant/invoice/cancel` (повний або частковий) | API `refund` |
| Split | У публічній документації не знайдено | **Є** (сабмерчанти, `splitReceiverId` у кошику), але чи працює в тесті — не сказано | **Є** (`split_rules`), вмикається окремо, про sandbox не сказано |

**Рекомендація: WayForPay з публічним тестовим мерчантом.** Команда може почати інтеграцію в перший же день без реєстрації ФОП і без особистих акаунтів. Split не потрібен, бо облік виплат ведемо самі (`venue_payouts`, §6 п. 7).
**Запасний варіант — monobank** (тестовий токен з особистого акаунта когось із команди). У нього найкраща документація вебхуків, а ECDSA-підпис з публічним ключем безпечніший за спільний секрет.
Схема від провайдера не залежить: колонка `provider`, своє `external_id`, адаптер у коді. Зміна провайдера стосується лише адаптера, не БД.

Застереження для WayForPay:
- Тестовий секретний ключ публічний, тож будь-хто може підробити вебхук до нашого стенду. Для демо це прийнятно, у продакшні буде власний ключ.
- Автоповернення тестових платежів через ~15 хв: на захисті показуйте refund одразу після оплати.
- `serviceUrl` має бути публічно доступним: задеплоєний бекенд або тунель на час розробки.

Джерела:
- WayForPay — тестові реквізити (офіційно): https://wiki.wayforpay.com/view/852472
- WayForPay — тестові картки й автоповернення в тестовому режимі (довідка Weblium): https://help.weblium.com/en-us/article/68h3dc
- monobank — тестування: https://monobank.ua/api-docs/acquiring/dev/test/docs--testing
- monobank — перевірка підпису вебхука: https://monobank.ua/api-docs/acquiring/dev/webhooks/verify
- monobank — split і створення інвойсу: https://monobank.ua/api-docs/acquiring/methods/split , https://monobank.ua/api-docs/acquiring/methods/split/post--api--merchant--invoice--create
- monobank — скасування (refund): https://monobank.ua/api-docs/acquiring/methods/split/post--api--merchant--invoice--cancel
- monobank — отримання токена: https://monobank.ua/knowledge-base/acquiring/online/website/api/token
- LiqPay — тестування (sandbox-ключі, картки): https://www.liqpay.ua/doc/api/testing
- LiqPay — checkout і `split_rules`: https://www.liqpay.ua/doc/api/internet_acquiring/checkout
