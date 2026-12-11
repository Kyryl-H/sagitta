# Їжик

Вебзастосунок для Житомира: кав'ярні, пекарні й магазини продають їжу, яку треба реалізувати сьогодні, зі знижкою 50–70%. Покупець бронює й оплачує товар онлайн, отримує 4-значний код і забирає замовлення в закладі. Непродане заклад може передати благодійному фонду.

Команда **Sagitta** · практика в Політехніці, грудень 2026 · захист MVP — 24.12.2026

## Стек

| Шар | Технології |
| --- | --- |
| Сторінки | EJS-шаблони на сервері, HTML + CSS (Pico.css), чистий JS у браузері |
| Бекенд | Node.js, Express 5, TypeScript |
| База даних | PostgreSQL (Neon), драйвер `pg`, міграції `node-pg-migrate` |
| Авторизація | `bcrypt`, JWT у cookie `httpOnly`, `zod`, `helmet`, `express-rate-limit` |
| Інтеграції | WayForPay (тестовий режим), Cloudinary (фото), Leaflet + OpenStreetMap (карта) |
| Хостинг | Render; зовнішній пінгер `/health` |

Чому саме так — у [docs/adr/ADR-001-stack.md](docs/adr/ADR-001-stack.md).

## Структура

```
.github/            шаблон PR, CI
backend/            застосунок: сервер, API, сторінки
  src/              TypeScript: routes/pages, routes/api, services, db, middleware, jobs
  views/            EJS-шаблони сторінок
  public/           CSS, JS для браузера, зображення, manifest.json
  migrations/       SQL-міграції
docs/               архітектура, ERD, API, ADR, інтерв'ю, бренд
```

Окремого фронтенд-застосунку немає: після пітчу 09.12 сторінки рендерить сервер через EJS (`backend/views`).

## Запуск локально

Потрібно: Node.js 20+, доступ до гілки `dev` у Neon.

```bash
cd backend
npm ci
cp .env.example .env      # заповнити значення (див. нижче)
npm run dev               # http://localhost:3000
```

Перевірка: `http://localhost:3000/health` → `{"status":"ok","db":"connected"}`.

| Команда | Що робить |
| --- | --- |
| `npm run dev` | Запуск із перезавантаженням (`tsx watch`) |
| `npm run build` | Збірка TypeScript у `dist/` |
| `npm start` | Запуск зібраної версії (`node dist/index.js`) |
| `npm run migrate` | Застосувати міграції *(з'явиться в Спринті 1)* |
| `npm run seed` | Демо-дані Житомира *(з'явиться в Спринті 1)* |
| `npm run fake-webhook <id> success\|fail` | Імітація вебхука оплати локально *(з'явиться в Спринті 1)* |

### Змінні середовища

| Змінна | Для чого |
| --- | --- |
| `DATABASE_URL` | Neon, pooled-підключення для застосунку |
| `DATABASE_URL_DIRECT` | Neon, пряме підключення для міграцій |
| `JWT_SECRET` | Підпис токенів сесії |
| `WFP_MERCHANT_ACCOUNT`, `WFP_SECRET_KEY`, `WFP_DOMAIN` | WayForPay |
| `CLOUDINARY_URL` | Завантаження фото |
| `APP_URL` | Адреса сайту для повернення з оплати й вебхука |
| `PORT`, `NODE_ENV`, `TZ=Europe/Kyiv` | Порт, режим, часовий пояс |

`.env` ніколи не комітимо. У репозиторії лише `.env.example` із заглушками.

## Як працюємо

- Пряма робота в `main` заборонена: гілка → Pull Request → рев'ю (1 схвалення) → merge.
- Гілки: `feature/…`, `fix/…`, `docs/…`. Щоранку `git pull` і merge `main` у свою гілку.
- Коміти: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`.
- PR — до ~300 рядків, одна задача з дошки, опис за шаблоном.
- Рев'ю навхрест: Кирил ↔ Віка (код), документи — будь-хто з команди.
- Код форматує Prettier (`.prettierrc` у корені).
- Перед `git add .` — `git status`.

## Посилання

- Сайт (Render): https://izhyk.onrender.com · перевірка: https://izhyk.onrender.com/health
- Дошка задач: `[вставити URL GitHub Projects]`
- Прототип у Figma: `[вставити URL]`
- Архітектура: [docs/architecture.png](docs/architecture.png) · модель даних: [docs/erd.md](docs/erd.md)

## Команда

| Хто | Роль |
| --- | --- |
| Кирил | Team Lead / Backend |
| Віка | UX/UI / Frontend |
| Ліза | Product Owner |
| Максим | Маркетинг |
