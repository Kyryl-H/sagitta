# API «Їжик»

Контракт між бекендом і фронтендом. Описано те, що вже реалізовано в коді. Розділи з позначкою **(план)** — домовленість, код ще пишеться.

Базова адреса: локально `http://localhost:3000`, прод `https://izhyk.onrender.com`.

## Загальні правила

**Формат.** Тіло запиту — тільки JSON (`Content-Type: application/json`). Звичайна відправка HTML-форми (`form-urlencoded`) не розбирається, тому форми відправляємо через `fetch`. Максимальний розмір тіла — 100 KB, більше → `413`.

**Телефон.** Бекенд приймає `0671234567`, `380671234567`, `+38 (067) 123-45-67` і сам приводить до `+380XXXXXXXXX`. У відповідях телефон завжди у форматі `+380XXXXXXXXX`.

**Авторизація.** Токени живуть у httpOnly cookie, JavaScript їх не бачить і нічого з ними робити не треба. Браузер надсилає їх сам. Для `fetch` на тому ж домені нічого додавати не потрібно.

| Cookie | Живе | Навіщо |
|---|---|---|
| `access_token` | 15 хв | доступ до API і сторінок |
| `refresh_token` | 7 днів | отримати новий `access_token` |

**Формат помилки.** Усі помилки мають однакову форму:

```json
{
  "error": "Перевірте поля форми",
  "fields": {
    "phone": "Номер має бути у форматі +380XXXXXXXXX",
    "password": "Пароль має містити щонайменше 8 символів"
  }
}
```

- `error` — загальне повідомлення, показуємо над формою.
- `fields` — є лише при помилках валідації (`400`) і для зайнятого номера (`409`). Ключ = назва поля, показуємо текст під відповідним полем. Не `alert()`.

**Коди відповідей.**

| Код | Значення | Що робить фронт |
|---|---|---|
| 200 / 201 / 204 | успіх | — |
| 400 | неправильні поля | показати `fields` під полями |
| 401 | не увійшов або сесія скінчилась | див. «Оновлення сесії» нижче |
| 403 | немає прав (не та роль) | повідомлення «Недостатньо прав» |
| 409 | конфлікт (номер зайнятий; refresh уже зроблено іншою вкладкою) | залежить від маршруту |
| 413 | завеликий запит | повідомлення з `error` |
| 429 | забагато спроб | показати `error`, кнопку тимчасово вимкнути; заголовок `Retry-After` — через скільки секунд можна знову |
| 503 | сервер перевантажений | показати `error`, запропонувати повторити |
| 500 | помилка сервера | загальне повідомлення |

## Оновлення сесії (обов'язково для всіх запитів до API)

Access-токен живе 15 хвилин, тому `401` — це нормальна ситуація. Правило:

1. Запит повернув `401` → один раз викликати `POST /api/auth/refresh`.
2. Refresh повернув `204` або `409` → повторити початковий запит.
3. Refresh повернув `401` → сесія скінчилась, перейти на `/login`.

Готова функція, щоб не повторювати це в кожному місці (`public/js/api.js`):

```js
// Wrapper around fetch: sends JSON, refreshes the session once on 401
export async function api(url, { method = 'GET', body } = {}) {
  const send = () =>
    fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });

  let res = await send();

  // Skip refresh for auth endpoints themselves, otherwise a wrong password would loop
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST' });
    if (refresh.status === 204 || refresh.status === 409) {
      res = await send();
    } else {
      window.location.href = '/login';
      return null;
    }
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
```

Приклад для форми входу:

```js
const result = await api('/api/auth/login', {
  method: 'POST',
  body: { phone: form.phone.value, password: form.password.value },
});

if (result.ok) {
  window.location.href = '/';
} else {
  showErrors(result.data); // data.error над формою, data.fields під полями
}
```

## Автентифікація

### `POST /api/auth/register`

Реєстрація покупця або власника закладу. Після успіху користувач одразу залогінений (cookie встановлено).

Запит:

```json
{
  "name": "Кирил",
  "phone": "067 123 45 67",
  "password": "supersecret1",
  "role": "buyer",
  "termsAccepted": true
}
```

| Поле | Обов'язкове | Правила |
|---|---|---|
| `name` | так | 1–100 символів |
| `phone` | так | український мобільний, див. «Телефон» |
| `password` | так | 8–128 символів |
| `role` | ні | `buyer` (за замовчуванням) або `venue`. Для `/register/venue` — `venue` |
| `termsAccepted` | так | має бути `true` (чекбокс «Погоджуюсь з умовами та політикою») |

Відповіді:

- `201` — `{ "user": { "id": "1", "name": "Кирил", "phone": "+380671234567", "role": "buyer" } }`
- `400` — помилки полів у `fields`
- `409` — `fields.phone`: «Цей номер уже зареєстровано»
- `429` — більше 10 реєстрацій за 15 хв з одного IP

Реєстрація з `role: "venue"` створює лише акаунт власника. Сам заклад (назва, адреса, точка на карті) створюється наступним кроком — онбордингом точки **(план, #24)**.

### `POST /api/auth/login`

Запит:

```json
{ "phone": "+380671234567", "password": "supersecret1" }
```

Відповіді:

- `200` — `{ "user": { "id", "name", "phone", "role" } }` (`phone: null` для акаунтів, створених через Google), cookie встановлено
- `400` — порожні або неправильні поля в `fields`
- `401` — «Невірний телефон або пароль» (навмисно одне повідомлення для обох випадків)
- `429` — 5 спроб за хвилину з одного IP або 10 невдалих спроб для одного номера за 15 хв
- `503` — сервер перевантажений

Після входу перенаправляти за роллю: `buyer` → `/`, `venue` → кабінет закладу **(план)**, `admin` → адмінка **(план)**.

### `POST /api/auth/refresh`

Тіла немає, бере `refresh_token` з cookie. Викликається автоматично функцією `api()`, вручну не потрібно.

- `204` — нові cookie встановлено
- `409` — іншу вкладку щойно оновлено, cookie вже нові: просто повторити свій запит
- `401` — сесія скінчилась або токен відкликано, cookie видалено → `/login`
- `429` — більше 30 запитів за хвилину

### `POST /api/auth/logout`

Тіла немає. Завершує сесію цього пристрою і видаляє cookie. Можна викликати повторно.

- `204`

Після виходу — перехід на `/`.

### `GET /api/auth/me`

Поточний користувач. Перевіряє сесію в базі, тому відкликана сесія одразу дає `401`.

- `200` — `{ "user": { "id", "name", "phone", "role" } }` (`phone: null` для акаунтів, створених через Google)
- `401` — не увійшов

### Вхід через Google

Звичайні переходи браузера (не `fetch`): кнопка «Продовжити з Google» на `/login`, `/register`, `/register/venue`. Кнопка показується, лише якщо на сервері задані `GOOGLE_CLIENT_ID` і `GOOGLE_CLIENT_SECRET` (`googleAuthEnabled` у шаблонах).

`GET /api/auth/google?intent=login|register&role=buyer|venue&next=/path&terms=1` → редірект на вибір акаунта Google.
- `intent=register` потребує `terms=1` (галочка «Погоджуюсь з умовами» на формі), інакше повернення з `google_error=terms`.
- `next` — лише шлях усередині сайту, як на сторінці входу.
- Захист: `state` (CSRF), `nonce`, PKCE (S256). Усе це живе 10 хвилин у підписаній httpOnly cookie `google_oauth`.

`GET /api/auth/google/callback` — сюди повертає Google. Перевіряє ID token (підпис, `aud`, `nonce`), приймає лише підтверджений Google email.
- Акаунт з цим Google є → вхід (ті самі cookies, що після `POST /api/auth/login`) → `next` або `/` (покупець) / `/venue` (заклад).
- Акаунта немає і `intent=register` → новий користувач з `role`, ім'ям і email з Google, без телефону й пароля → `/` або `/venue/onboarding` для закладу.
- Акаунта немає і `intent=login` → `/register?google_error=no_account`: людина обирає роль і погоджується з умовами.

Помилки — редірект назад на сторінку входу чи реєстрації з `?google_error=`: `cancelled` (натиснули «Скасувати»), `no_account`, `terms`, `unverified_email`, `email_taken` (ця пошта вже в іншого акаунта), `expired` (cookie застаріла або `state` не збігся), `unavailable` (ключі не задані), `failed`.

Акаунт Google не має телефону: у відповідях `user.phone` може бути `null`.

## Заклади

Потрібен вхід (гість → `401 «Потрібно увійти»`). Створити заклад може лише користувач з роллю `venue`; переглядати — учасники закладу й адмін.

### `POST /api/venues`

Створює заклад, власник автоматично стає `owner`. Заклад потрапляє на модерацію (`status: "pending"`) і з'явиться в каталозі після підтвердження адміном.

```json
{
  "name": "Кав'ярня «Ранок»",
  "address": "вул. Київська, 15, Житомир",
  "lat": 50.2547,
  "lng": 28.6587,
  "phone": "063 111 22 33",
  "openingHours": "Пн–Нд 08:00–21:00",
  "payoutIban": "UA21 3223 1300 0002 6007 2335 6600 1",
  "qualityAccepted": true
}
```

| Поле | Обов'язкове | Правила |
|---|---|---|
| `name` | так | 1–100 символів |
| `address` | так | 5–200 символів |
| `lat`, `lng` | так | точка з карти, лише в межах Житомира; усі помилки — під ключем `fields.location` |
| `phone` | так | як при реєстрації |
| `openingHours` | так | текст, 3–100 символів |
| `payoutIban` | ні | `UA` + 27 цифр, пробіли й тире можна; перевіряється контрольна сума |
| `qualityAccepted` | так | `true` (чекбокс «Підтверджую вимоги до якості продукції») |

Відповіді: `201` `{ venue }`; `400` з `fields`; `401` — не увійшов; `403 «Недостатньо прав»` — роль не `venue` (зокрема адмін); `409` — уже 3 заклади на перевірці.

Реєстрація закладу на фронті — два запити: спочатку `POST /api/auth/register` з `role: "venue"`, потім `POST /api/venues`.

### `GET /api/venues/mine`

Мої заклади: `{ venues: [{ id, name, status, rejectReason, memberRole, ... }] }`. Статуси: `pending` — на перевірці, `verified` — підтверджено, `rejected` — відхилено (причина в `rejectReason`). Архівні заклади (`archived`) у списку не повертаються. Новіші — першими.

### `GET /api/venues/:venueId`

Дані закладу для кабінету, лише для його учасників; чужий або неіснуючий → `404`. `payoutIban` бачать тільки `owner` і адмін.

## Товари закладу

### `POST /api/venues/:venueId/offers`

Лише для підтвердженого закладу: `pending` → `403 «Заклад ще на перевірці»`, `rejected` / `archived` → `403 «Заклад неактивний, додавати товари не можна»`. Форма з фото — `multipart/form-data`, без фото можна JSON. Не більше 30 нових товарів на годину.

```js
// Sending the offer form with a photo
const form = new FormData(document.querySelector('#offerForm')); // includes <input type="file" name="photo">
const res = await fetch(`/api/venues/${venueId}/offers`, { method: 'POST', body: form });
// do not set Content-Type yourself, the browser adds the boundary
```

| Поле | Обов'язкове | Правила |
|---|---|---|
| `title` | так | 1–120 символів |
| `description` | ні | до 500 символів |
| `category` | так | `bakery`, `ready_meal`, `dessert`, `groceries`, `drinks`, `other` (підписи — `GET /api/categories`) |
| `price` | так | ціна зі знижкою, грн: `"25"`, `"25,50"`; 1–50 000 |
| `oldPrice` | так | звичайна ціна, більша за `price` |
| `quantity` | так | ціле 1–999 |
| `pickupFrom` | ні | початок видачі, за замовчуванням зараз |
| `pickupUntil` | так | кінець видачі: щонайменше через 15 хв і не пізніше ніж через 24 год |
| `photo` | ні | файл JPG/PNG/WebP до 5 МБ |

Час можна слати прямо з `<input type="datetime-local">` (`"2026-12-16T19:00"`) — сервер читає його як київський.

Відповіді: `201` `{ offer }` (поля як у списку нижче; `photoUrl` — посилання Cloudinary); `400` з `fields`; `413` — фото завелике; `429` — забагато товарів за годину.

### `GET /api/venues/:venueId/offers`

Товари закладу для кабінету: `{ offers: [{ id, venueId, title, description, category, categoryLabel, photoUrl, priceKop, oldPriceKop, discountPercent, qtyTotal, qtyLeft, pickupFrom, pickupUntil, status, createdAt }] }`, ті, що ще продаються, — зверху. `status`: `active`, `sold_out` (усе розібрали), `expired`, `withdrawn`, `donated` — так само, як на сторінці товару в каталозі.

## Каталог (публічний, без входу)

### `GET /api/offers`

Активні товари підтверджених закладів: не протерміновані й не розпродані.

| Параметр | Опис |
|---|---|
| `lat`, `lng` | точка покупця (геолокація) — сортування за відстанню; лише обидва разом, до 15 знаків після коми (`coords.latitude` можна слати як є) |
| `district` | код району, якщо геолокації немає (`GET /api/districts`) |
| `category` | фільтр за категорією |
| `radiusKm` | лише ближче ніж N км (0,5–30); працює з точкою або районом, без них ігнорується |
| `limit`, `offset` | сторінки: `limit` 1–100 (за замовчуванням 30), `offset` 0–5000; чи є наступна сторінка — `hasMore` |
| `q` | пошук за назвою товару **або** закладу, без урахування регістру, до 60 символів; `%` і `_` шукаються буквально |
| `pickup` | `today` — можна забрати сьогодні (за київським часом), `tomorrow` — завтра, `any` (за замовчуванням) |
| `sort` | `nearest` — найближчі (потрібна точка або район, інакше стає `ending`), `ending` — скоро закінчиться, `cheapest` — найдешевші, `discount` — найбільша знижка. За замовчуванням `nearest`, якщо є точка чи район, інакше `ending` |

Точка має пріоритет над районом. Без точки й району `distanceKm: null`. У відповіді `sort` — яке сортування застосовано насправді.

**Фільтрувати, шукати й сортувати — лише через ці параметри, не в браузері:** з пагінацією браузер бачить тільки поточну сторінку. «Показати ще» — той самий запит з `offset = offset + limit`, поки `hasMore: true`.

Кожен параметр — одне значення: `?category=a&category=b` → `400` «Вкажіть одне значення».

`origin` — від чого рахували відстань: `{ "type": "point" }` (геолокація), `{ "type": "district", "district", "name" }` або `null` (без відстані).

Помилки: `400` `{ "error": "Некоректні параметри пошуку", "fields": { "lat": "Потрібні обидві координати: lat і lng" } }` — ключі `lat`, `lng`, `district`, `category`, `radiusKm`, `limit`, `offset`, `q`, `pickup`, `sort`.

```json
{
  "offers": [
    {
      "id": "12",
      "title": "Круасани з маслом",
      "description": "Свіжі, з ранкової випічки",
      "category": "bakery",
      "categoryLabel": "Випічка",
      "photoUrl": "https://res.cloudinary.com/.../croissant.jpg",
      "priceKop": 2500,
      "oldPriceKop": 6000,
      "discountPercent": 58,
      "qtyLeft": 6,
      "pickupFrom": "2026-12-16T08:00:00.000Z",
      "pickupUntil": "2026-12-16T12:00:00.000Z",
      "distanceKm": 0.4,
      "venue": { "id": "3", "name": "Пекарня «Хлібний двір»", "address": "вул. Київська, 15, Житомир", "lat": 50.25466, "lng": 28.66398 }
    }
  ],
  "origin": { "type": "district", "district": "stare-misto", "name": "Старе місто" },
  "sort": "nearest",
  "hasMore": false
}
```

Ціни в копійках: `2500` → «25,00 грн». Час — у UTC, показувати в київському: `new Date(pickupUntil).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' })`. Фото без `photoUrl` — показати заглушку за категорією. Легше фото: вставити `/upload/f_auto,q_auto,w_600/` в URL Cloudinary.

### `GET /api/offers/:offerId`

Сторінка товару: те саме + `status` (`active`, `sold_out`, `expired`, `withdrawn`, `donated`) і дані закладу (`venue.phone` — телефон закладу, не власника; `venue.openingHours`, `venue.photoUrl`). Товар закладу, що не підтверджений (`pending`, `rejected`, `archived`), чи неіснуючий → `404 «Товар не знайдено»`.

### `GET /api/venues/:venueId/public`

Сторінка закладу для покупців (`/venues/:id`), без входу. Лише підтверджені заклади; неіснуючий чи не підтверджений (`pending`, `rejected`, `archived`) → `404 «Заклад не знайдено»`.

`offers` — у тому ж форматі, що в `GET /api/offers` (`distanceKm: null`): лише активні, з залишком і з видачею в майбутньому, до 100 штук, спершу ті, що скоро закінчуються.

```json
{
  "venue": {
    "id": "3",
    "name": "Пекарня «Хлібний двір»",
    "address": "вул. Київська, 15, Житомир",
    "lat": 50.25466,
    "lng": 28.66398,
    "phone": "+380412421531",
    "openingHours": "Пн–Нд 07:00–21:00",
    "photoUrl": null
  },
  "offers": []
}
```

### `GET /api/districts`, `GET /api/categories`

Списки для випадаючих меню: `{ districts: [{ code, name, lat, lng }] }`, `{ categories: [{ value, label }] }`.

## Демо-акаунти

`npm run seed` створює 3 підтверджені заклади з товарами і демо-акаунти (пароль — `SEED_PASSWORD` з `.env`, у репозиторії його немає):

| Роль | Телефон |
|---|---|
| власник «Хлібний двір» | `+380500000001` |
| власник «Смачна хата» | `+380500000002` |
| власник «Солодкий ранок» | `+380500000003` |
| покупець | `+380500000010` |
| адмін | `+380500000099` |

Товари seed живуть 10–20 годин від запуску — запускати seed зранку в день демо. Повторний запуск перестворює демо-заклади (id товарів змінюються), але не розлогінює демо-акаунти.

Seed працює лише на гілці Neon з `SEED_ALLOWED_BRANCH` (`.env`), інакше зупиняється; на старті друкує хост і `branch_id`. Якщо номер демо-акаунта вже зайнятий справжнім користувачем, seed зупиняється й нічого не змінює.

## Сторінки (EJS) (план)

Сторінки рендерить сервер. Кожен шаблон отримує в `locals`:

| Змінна | Тип | Опис |
|---|---|---|
| `user` | `{ id, name, phone, role }` або `null` | поточний користувач; `null` для гостя |

Перші сторінки:

| Маршрут | Хто бачить | Дані в шаблоні | Що робить |
|---|---|---|---|
| `GET /login` | гість (залогіненого — редирект на `/`) | `user` | форма → `POST /api/auth/login` |
| `GET /register` | гість | `user` | форма покупця → `POST /api/auth/register` з `role: "buyer"` |
| `GET /register/venue` | гість | `user` | форма власника → `POST /api/auth/register` з `role: "venue"`, далі онбординг точки |
| `GET /terms` | усі | `user`, `termsVersion` | текст умов |
| `GET /privacy` | усі | `user`, `termsVersion` | політика конфіденційності |
| `GET /catalog` | усі (`optionalAuth`) | `user` | дані бере з `GET /api/offers` |
| `GET /venue/offers/new` | власник (`requirePageRole('venue')`) | `user` | форма → `POST /api/venues/:venueId/offers`; `venueId` — з `GET /api/venues/mine` |

Правила для шаблонів:

- Дані користувача виводити тільки через `<%= %>` (екранує HTML). `<%- %>` — лише для своїх partials.
- Сторінки, де потрібен вхід, сервер сам перенаправляє на `/login`, а прострочений access-токен оновлює без участі фронта.
- Посилання на `/terms` і `/privacy` мають бути поруч із чекбоксом згоди в обох формах реєстрації.
