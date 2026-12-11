# Беклог «Їжика»

Усього задач: **57**. Пріоритети й ID вимог (F-xx) — з ТЗ.

## Спринт 0 · 11.12 — 18 задач

| # | Задача | Напрям | Пріоритет | Виконавець | Вимоги |
| --- | --- | --- | --- | --- | --- |
| 1 | Перевести бекенд з Prisma на pg + node-pg-migrate | backend | Must | Кирил | — |
| 2 | Перша міграція: таблиці MVP з урахуванням 8 змін ERD | backend | Must | Кирил | — |
| 3 | Гілки Neon main і dev, змінні DATABASE_URL / DATABASE_URL_DIRECT | infra | Must | Кирил | — |
| 4 | Деплой на Render + GET /health + пінгер cron-job.org | infra | Must | Кирил | — |
| 5 | CI: tsc --noEmit і prettier --check на кожен PR | infra | Must | Кирил | — |
| 6 | README, шаблон PR, docs/architecture.png, docs/erd.md | docs | Must | Кирил | — |
| 7 | ADR-001: оновити під стек EJS + Express + pg | docs | Must | Кирил | — |
| 8 | Прототип у Figma: каталог, картка, оплата, «Мої бронювання», кабінет закладу | frontend | Must | Віка | — |
| 9 | Каркас views/partials (head, header, footer) + Pico.css у public/vendor | frontend | Must | Віка | — |
| 10 | Довідник районів Житомира з координатами центрів | product | Must | Ліза | F-02 |
| 11 | Чекліст перевірки закладу перед підтвердженням | product | Must | Ліза | F-40 |
| 12 | docs/interviews.md: інтерв'ю з Катериною + підсумок Google Forms | docs | Must | Ліза | — |
| 13 | Інтерв'ю №2: заклад «Маріо» | product | Must | Кирил | — |
| 14 | Інтерв'ю №3: ще один заклад | product | Must | Максим | — |
| 15 | Інтерв'ю №4: благодійний фонд | product | Must | Ліза | F-31 |
| 16 | Інтерв'ю №5: покупець-студент | product | Must | Віка | — |
| 17 | Чернетки «Умови використання» і «Політика конфіденційності» | marketing | Must | Максим | F-52 |
| 18 | Оновити слайд стеку (онлайн-оплата в MVP) | marketing | Should | Максим | — |

## Спринт 1 · 12–18.12 — 26 задач

| # | Задача | Напрям | Пріоритет | Виконавець | Вимоги |
| --- | --- | --- | --- | --- | --- |
| 1 | Реєстрація, вхід, вихід | backend | Must | Кирил | F-04, F-52 |
| 2 | Middleware: optionalAuth, requireApiRole, requirePageRole, venueAccess | backend | Must | Кирил | — |
| 3 | docs/api.md: контракти даних для шаблонів і тіла запитів API | backend | Must | Кирил | — |
| 4 | Онбординг точки: POST /api/venues | backend | Must | Кирил | F-20 |
| 5 | Товари: створення з фото (multer → Cloudinary) | backend | Must | Кирил | F-21 |
| 6 | Каталог: відстань, райони, картка товару, сторінка закладу | backend | Must | Кирил | F-01, F-02, F-03 |
| 7 | Бронювання: атомарне списання, ліміт 2 неоплачених | backend | Must | Кирил | F-05 |
| 8 | WayForPay: форма оплати, вебхук, підпис, ідемпотентність | backend | Must | Кирил | F-05, F-51 |
| 9 | Скрипт npm run fake-webhook | backend | Must | Кирил | — |
| 10 | Протермінування: у запитах + node-cron | backend | Must | Кирил | F-50 |
| 11 | Видача за кодом: POST /api/venues/:venueId/pickup | backend | Must | Кирил | F-23 |
| 12 | «Не можу видати» + повернення коштів | backend | Must | Кирил | F-24, F-51 |
| 13 | Seed демо-даних Житомира | backend | Must | Кирил | — |
| 14 | Сторінки /, /terms, /privacy | frontend | Must | Віка | F-52 |
| 15 | Сторінки /login, /register, /register/venue | frontend | Must | Віка | F-04 |
| 16 | /venue/onboarding з вибором точки на карті | frontend | Must | Віка | F-20 |
| 17 | Форма додавання товару | frontend | Must | Віка | F-21 |
| 18 | /catalog: список із відстанню, вибір району при відмові геолокації | frontend | Must | Віка | F-01, F-02 |
| 19 | /offers/:id і /venues/:id | frontend | Must | Віка | F-03 |
| 20 | Кнопка «Забронювати й оплатити» з правилом неявки | frontend | Must | Віка | F-05 |
| 21 | /my: коди, статуси, історія | frontend | Must | Віка | F-06 |
| 22 | /venue/dashboard: броні, введення коду, «Не можу видати» | frontend | Must | Віка | F-22, F-23, F-24 |
| 23 | Демо-дані для seed (заклади, товари, ціни) | product | Must | Ліза | — |
| 24 | Приймання демо-сценарію на Render до 18.12 | product | Must | Ліза | — |
| 25 | Тексти головної, підказок і помилок | marketing | Must | Максим | — |
| 26 | Слайди: проблема, модель заробітку, конкуренти | marketing | Must | Максим | — |

## Спринт 2 · 19–22.12 — 13 задач

| # | Задача | Напрям | Пріоритет | Виконавець | Вимоги |
| --- | --- | --- | --- | --- | --- |
| 1 | Скасування броні покупцем + повернення коштів | backend | Should | Кирил | F-07 |
| 2 | Пошук за назвою і фільтри в API | backend | Should | Кирил | F-08 |
| 3 | Редагування й зняття товару | backend | Should | Кирил | F-25 |
| 4 | «Повторити вчорашнє» | backend | Should | Кирил | F-26 |
| 5 | Фонд: реєстрація, «Віддати фонду», прийняття | backend | Should | Кирил | F-30, F-31 |
| 6 | QR-редирект /v/:id | backend | Should | Кирил | F-53 |
| 7 | Фільтри й карта Leaflet у каталозі | frontend | Should | Віка | F-08, F-09 |
| 8 | /profile і /fund | frontend | Should | Віка | F-10, F-31 |
| 9 | Мобільна верстка від 360 px + manifest.json та іконки | frontend | Should | Віка | F-54 |
| 10 | Тести бронювання й вебхука | backend | Could | Кирил | — |
| 11 | Telegram-сповіщення закладу про нову бронь | backend | Could | Кирил | F-28 |
| 12 | Повний прогін сценарію на телефоні + демо-акаунти | product | Must | Ліза | — |
| 13 | Відео демо (запасний план) і фінальна презентація | marketing | Must | Максим | — |

## Підсумок

| Виконавець | Задач |
| --- | --- |
| Кирил | 29 |
| Віка | 15 |
| Ліза | 7 |
| Максим | 6 |

| Пріоритет | Задач |
| --- | --- |
| Must | 45 |
| Should | 10 |
| Could | 2 |
