# Створює задачі беклогу на GitHub і додає їх у дошку GitHub Projects.
# Потрібно: GitHub CLI (winget install GitHub.cli), gh auth login,
#            gh auth refresh -s project (доступ до дошок).
# Запуск з кореня репозиторію:  powershell -ExecutionPolicy Bypass -File scripts/create-issues.ps1

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Owner = 'Kyryl-H'
$ProjectNumber = 2   # github.com/users/Kyryl-H/projects/2
$Assignee = @{ 'Кирил' = 'Kyryl-H'; 'Віка' = 'dreterly'; 'Максим' = 'akisonchikq'; 'Ліза' = '' }

$labels = @(
  @('backend','1d76db'), @('frontend','5319e7'), @('infra','0e8a16'), @('docs','c5def5'),
  @('product','fbca04'), @('marketing','d93f0b'),
  @('Must','b60205'), @('Should','fbca04'), @('Could','c2e0c6'),
  @('S0','bfdadc'), @('S1','bfdadc'), @('S2','bfdadc')
)
foreach ($l in $labels) { gh label create $l[0] --color $l[1] --force | Out-Null }

$tasks = @'
[
 {
  "title": "Перевести бекенд з Prisma на pg + node-pg-migrate",
  "labels": "backend,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПрибрати Prisma, додати pool у db/pool.ts, скрипт npm run migrate з DATABASE_URL_DIRECT."
 },
 {
  "title": "Перша міграція: таблиці MVP з урахуванням 8 змін ERD",
  "labels": "backend,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nusers, venues, venue_members, funds, offers, reservations, payments, venue_payouts, donations. Зміни — ТЗ, розділ 7."
 },
 {
  "title": "Гілки Neon main і dev, змінні DATABASE_URL / DATABASE_URL_DIRECT",
  "labels": "infra,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nmain — для Render і демо, dev — спільна для розробки. Оновити .env.example."
 },
 {
  "title": "Деплой на Render + GET /health + пінгер cron-job.org",
  "labels": "infra,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nBuild: npm ci --include=dev && npm run build && npm run migrate. Пінгер кожні 10 хв."
 },
 {
  "title": "CI: tsc --noEmit і prettier --check на кожен PR",
  "labels": "infra,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nGitHub Actions, обов'язкова перевірка в ruleset main."
 },
 {
  "title": "README, шаблон PR, docs/architecture.png, docs/erd.md",
  "labels": "docs,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПокласти в main; посилання — у паспорт, розділи 7–8."
 },
 {
  "title": "ADR-001: оновити під стек EJS + Express + pg",
  "labels": "docs,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\ndocs/adr/ADR-001-stack.md: рішення, чому, альтернативи, ризики."
 },
 {
  "title": "Прототип у Figma: каталог, картка, оплата, «Мої бронювання», кабінет закладу",
  "labels": "frontend,Must,S0",
  "body": "**Виконавець:** Віка\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПосилання з доступом «Anyone with the link can view» — у паспорт."
 },
 {
  "title": "Каркас views/partials (head, header, footer) + Pico.css у public/vendor",
  "labels": "frontend,Must,S0",
  "body": "**Виконавець:** Віка\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПерший PR Віки."
 },
 {
  "title": "Довідник районів Житомира з координатами центрів",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** F-02\\n**Спринт 0 · 11.12**\\n\\n5–8 районів: назва, lat, lng. Передати Кирилу для districts.ts."
 },
 {
  "title": "Чекліст перевірки закладу перед підтвердженням",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** F-40\\n**Спринт 0 · 11.12**\\n\\nЗаклад існує, точка на карті збігається з адресою, дзвінок, немає дубліката."
 },
 {
  "title": "docs/interviews.md: інтерв'ю з Катериною + підсумок Google Forms",
  "labels": "docs,Must,S0",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПерший PR Лізи."
 },
 {
  "title": "Інтерв'ю №2: заклад «Маріо»",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nЗа шаблоном: хто, головна біль, цитата, як вирішує зараз. Записати в паспорт і docs/interviews.md."
 },
 {
  "title": "Інтерв'ю №3: ще один заклад",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Максим\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nНе друзі й не родина. Записати в паспорт і docs/interviews.md."
 },
 {
  "title": "Інтерв'ю №4: благодійний фонд",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** F-31\\n**Спринт 0 · 11.12**\\n\\nОкремо уточнити: чи приймає фонд товари з терміном «сьогодні», хто забирає."
 },
 {
  "title": "Інтерв'ю №5: покупець-студент",
  "labels": "product,Must,S0",
  "body": "**Виконавець:** Віка\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nМинулий досвід: де купує їжу, як шукає знижки, що зупиняє."
 },
 {
  "title": "Чернетки «Умови використання» і «Політика конфіденційності»",
  "labels": "marketing,Must,S0",
  "body": "**Виконавець:** Максим\\n**Вимоги:** F-52\\n**Спринт 0 · 11.12**\\n\\nПравило неявки, повернення коштів, які дані збираємо. Перший PR Максима: docs/legal/."
 },
 {
  "title": "Оновити слайд стеку (онлайн-оплата в MVP)",
  "labels": "marketing,Should,S0",
  "body": "**Виконавець:** Максим\\n**Вимоги:** —\\n**Спринт 0 · 11.12**\\n\\nПрибрати «онлайн-оплата після MVP»."
 },
 {
  "title": "Реєстрація, вхід, вихід",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-04, F-52\\n**Спринт 1 · 12–18.12**\\n\\nТелефон + пароль (bcrypt), JWT у cookie, згода з умовами (terms_accepted_at), token_version, rate limit."
 },
 {
  "title": "Middleware: optionalAuth, requireApiRole, requirePageRole, venueAccess",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\nПрава на точку — з venue_members на кожному запиті."
 },
 {
  "title": "docs/api.md: контракти даних для шаблонів і тіла запитів API",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\nПисати до того, як Віка верстає сторінку."
 },
 {
  "title": "Онбординг точки: POST /api/venues",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-20\\n**Спринт 1 · 12–18.12**\\n\\nТранзакція: venues (pending) + venue_members (owner); гарантія якості."
 },
 {
  "title": "Товари: створення з фото (multer → Cloudinary)",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-21\\n**Спринт 1 · 12–18.12**\\n\\nВікно видачі «з–до» ≤ 24 год, категорія, ціна < старої ціни."
 },
 {
  "title": "Каталог: відстань, райони, картка товару, сторінка закладу",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-01, F-02, F-03\\n**Спринт 1 · 12–18.12**\\n\\nГаверсинус у SQL, сортування за відстанню, лише verified-заклади й active-товари."
 },
 {
  "title": "Бронювання: атомарне списання, ліміт 2 неоплачених",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-05\\n**Спринт 1 · 12–18.12**\\n\\npending_payment, pay_until = +15 хв, код із 4 цифр."
 },
 {
  "title": "WayForPay: форма оплати, вебхук, підпис, ідемпотентність",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-05, F-51\\n**Спринт 1 · 12–18.12**\\n\\nБронь оплачена лише після вебхука з правильними підписом і сумою."
 },
 {
  "title": "Скрипт npm run fake-webhook",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\nПідписаний вебхук success/fail на localhost."
 },
 {
  "title": "Протермінування: у запитах + node-cron",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-50\\n**Спринт 1 · 12–18.12**\\n\\nНеоплачені резерви, неявка (+15 хв після «забрати до»), прострочені товари."
 },
 {
  "title": "Видача за кодом: POST /api/venues/:venueId/pickup",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-23\\n**Спринт 1 · 12–18.12**\\n\\nЛише оплачені броні; показати ім'я покупця й товар."
 },
 {
  "title": "«Не можу видати» + повернення коштів",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-24, F-51\\n**Спринт 1 · 12–18.12**\\n\\ncancel_reason = venue_cannot_fulfill, refund, лічильник для адміна."
 },
 {
  "title": "Seed демо-даних Житомира",
  "labels": "backend,Must,S1",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\n3 заклади, 1 фонд, ~15 товарів, акаунти всіх ролей."
 },
 {
  "title": "Сторінки /, /terms, /privacy",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-52\\n**Спринт 1 · 12–18.12**"
 },
 {
  "title": "Сторінки /login, /register, /register/venue",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-04\\n**Спринт 1 · 12–18.12**\\n\\nГалочка згоди з умовами, помилки з API."
 },
 {
  "title": "/venue/onboarding з вибором точки на карті",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-20\\n**Спринт 1 · 12–18.12**\\n\\nLeaflet: клік ставить lat/lng."
 },
 {
  "title": "Форма додавання товару",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-21\\n**Спринт 1 · 12–18.12**\\n\\nФото, назва, опис, категорія, ціни, кількість, вікно «з–до»."
 },
 {
  "title": "/catalog: список із відстанню, вибір району при відмові геолокації",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-01, F-02\\n**Спринт 1 · 12–18.12**"
 },
 {
  "title": "/offers/:id і /venues/:id",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-03\\n**Спринт 1 · 12–18.12**"
 },
 {
  "title": "Кнопка «Забронювати й оплатити» з правилом неявки",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-05\\n**Спринт 1 · 12–18.12**\\n\\nГалочка «Я розумію», перехід на сторінку WayForPay."
 },
 {
  "title": "/my: коди, статуси, історія",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-06\\n**Спринт 1 · 12–18.12**\\n\\nКод показувати лише для оплачених."
 },
 {
  "title": "/venue/dashboard: броні, введення коду, «Не можу видати»",
  "labels": "frontend,Must,S1",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-22, F-23, F-24\\n**Спринт 1 · 12–18.12**\\n\\nБанер «На перевірці» для pending."
 },
 {
  "title": "Демо-дані для seed (заклади, товари, ціни)",
  "labels": "product,Must,S1",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\nТаблиця для Кирила."
 },
 {
  "title": "Приймання демо-сценарію на Render до 18.12",
  "labels": "product,Must,S1",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**\\n\\nКаталог → бронювання → оплата → код → видача; звіт менторам."
 },
 {
  "title": "Тексти головної, підказок і помилок",
  "labels": "marketing,Must,S1",
  "body": "**Виконавець:** Максим\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**"
 },
 {
  "title": "Слайди: проблема, модель заробітку, конкуренти",
  "labels": "marketing,Must,S1",
  "body": "**Виконавець:** Максим\\n**Вимоги:** —\\n**Спринт 1 · 12–18.12**"
 },
 {
  "title": "Скасування броні покупцем + повернення коштів",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-07\\n**Спринт 2 · 19–22.12**\\n\\nДо початку вікна видачі."
 },
 {
  "title": "Пошук за назвою і фільтри в API",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-08\\n**Спринт 2 · 19–22.12**\\n\\nq, category, maxPrice."
 },
 {
  "title": "Редагування й зняття товару",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-25\\n**Спринт 2 · 19–22.12**\\n\\nКількість не нижче заброньованої."
 },
 {
  "title": "«Повторити вчорашнє»",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-26\\n**Спринт 2 · 19–22.12**\\n\\nUNIQUE copied_from_offer_id + ON CONFLICT DO NOTHING."
 },
 {
  "title": "Фонд: реєстрація, «Віддати фонду», прийняття",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-30, F-31\\n**Спринт 2 · 19–22.12**\\n\\nSELECT ... FOR UPDATE перед передачею; приймає перший фонд."
 },
 {
  "title": "QR-редирект /v/:id",
  "labels": "backend,Should,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-53\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Фільтри й карта Leaflet у каталозі",
  "labels": "frontend,Should,S2",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-08, F-09\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "/profile і /fund",
  "labels": "frontend,Should,S2",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-10, F-31\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Мобільна верстка від 360 px + manifest.json та іконки",
  "labels": "frontend,Should,S2",
  "body": "**Виконавець:** Віка\\n**Вимоги:** F-54\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Тести бронювання й вебхука",
  "labels": "backend,Could,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** —\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Telegram-сповіщення закладу про нову бронь",
  "labels": "backend,Could,S2",
  "body": "**Виконавець:** Кирил\\n**Вимоги:** F-28\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Повний прогін сценарію на телефоні + демо-акаунти",
  "labels": "product,Must,S2",
  "body": "**Виконавець:** Ліза\\n**Вимоги:** —\\n**Спринт 2 · 19–22.12**"
 },
 {
  "title": "Відео демо (запасний план) і фінальна презентація",
  "labels": "marketing,Must,S2",
  "body": "**Виконавець:** Максим\\n**Вимоги:** —\\n**Спринт 2 · 19–22.12**"
 }
]
'@ | ConvertFrom-Json

foreach ($t in $tasks) {
  $body = $t.body -replace '\\n', "`n"
  $who = ($t.body -split '\\n')[0] -replace '\*\*Виконавець:\*\* ', ''
  $login = $Assignee[$who]
  $url = $null
  if ($login) {
    $url = gh issue create --title $t.title --body $body --label $t.labels --assignee $login 2>$null
  }
  if (-not $url) {
    # без виконавця, якщо логіна немає або людина ще не прийняла запрошення в репозиторій
    $url = gh issue create --title $t.title --body $body --label $t.labels
  }
  Write-Host $url
  if ($ProjectNumber -gt 0) { gh project item-add $ProjectNumber --owner $Owner --url $url | Out-Null }
}
Write-Host "Створено задач: $($tasks.Count)"
