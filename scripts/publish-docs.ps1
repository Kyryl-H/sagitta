# Публікує README, шаблон PR, docs і беклог: гілка -> коміт -> push -> PR -> задачі на дошці.
# Запуск із C:\dev\sagitta:  powershell -ExecutionPolicy Bypass -File scripts\publish-docs.ps1
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
# Помилки ловимо через $LASTEXITCODE: 'Stop' у PowerShell 5 обриває скрипт на будь-якому stderr від gh/git.
$ErrorActionPreference = 'Continue'
Set-Location 'C:\dev\sagitta'

function Step($name, [scriptblock]$cmd) {
  Write-Host "`n== $name" -ForegroundColor Cyan
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "Крок «$name» завершився з помилкою. Зупиняюсь." }
}

# 1. GitHub CLI (спершу оновлюємо PATH: gh міг щойно встановитися)
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
Refresh-Path
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  Step 'Встановлення GitHub CLI' { winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements }
  Refresh-Path
}

# 2. Вхід у GitHub (відкриється браузер — підтвердь код)
gh auth status *> $null
if ($LASTEXITCODE -ne 0) { Step 'Вхід у GitHub' { gh auth login --hostname github.com --web --git-protocol https } }
Step 'Доступ до дошок (project)' { gh auth refresh --hostname github.com --scopes project }

# 3. Гілка від свіжого main
Step 'Оновлення main' { git fetch origin }
Step 'Перехід на main' { git checkout main }
Step 'Pull main' { git pull --ff-only origin main }
Step 'Нова гілка' { git checkout -B docs/readme-backlog }

# 4. Коміт лише потрібних файлів (.env не чіпаємо)
if (Test-Path 'scripts/pull_request_template.new.md') {
  Move-Item -Force 'scripts/pull_request_template.new.md' '.github/pull_request_template.md'
}
if (Test-Path 'frontend/.gitkeep') { Step 'Видалити порожню папку frontend' { git rm -q frontend/.gitkeep } }
Step 'git add' { git add README.md .github/pull_request_template.md docs/backlog.md docs/erd.md docs/architecture.png scripts/create-issues.ps1 scripts/publish-docs.ps1 }
git status --short
Step 'Коміт' { git commit -m 'docs: README, шаблон PR, беклог, ERD і схема архітектури' }
Step 'Push' { git push -u origin docs/readme-backlog }

# 5. Pull Request
$body = @'
## Що зроблено

- README під «Їжик»: стек, структура, запуск, змінні середовища, правила роботи
- Новий шаблон PR із чеклістом автора
- docs/backlog.md — беклог із 57 задач (Спринти 0–2)
- docs/erd.md і docs/architecture.png — модель даних і схема архітектури
- scripts/create-issues.ps1 — створення задач на дошці
- Видалено порожню папку frontend/ (сторінки рендерить сервер через EJS)

## Тип зміни

- [x] docs — документація

## Як перевірити

1. Відкрити README на GitHub і перевірити посилання.
2. Переглянути docs/backlog.md.

## Чекліст автора

- [x] Немає секретів, .env не в коміті
'@
Step 'Створення PR' { gh pr create --base main --head docs/readme-backlog --title 'docs: README, шаблон PR, беклог, ERD і схема архітектури' --body $body }

# 6. Задачі на дошці
Write-Host "`n== Створення 57 задач (кілька хвилин)" -ForegroundColor Cyan
& "$PSScriptRoot\create-issues.ps1"

Write-Host "`nГотово. PR чекає на схвалення Віки або Максима." -ForegroundColor Green
