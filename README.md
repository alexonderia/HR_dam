# HR DAM гостевая оценка резюме

Приложение принимает критерии и резюме без входа, обрабатывает документы и показывает отчет. Сохранены PDF, DOCX, DOC, RTF, TXT и ZIP, разбор нескольких кандидатов, оценка требований, скачивание HTML/PDF/CSV/JSON/TXT и удаление временных данных. Готовые отчёты сохраняются в IndexedDB браузера на 48 часов; серверные файлы и JSON-состояние временно находятся в Docker volume `guest_data`. S3 и SQLite не используются. Кабинет сотрудников, авторизация и постоянная база кандидатов исключены из текущей версии.

## Запуск

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run prepare:environment
docker compose --profile processing -f docker-compose.yml -f docker-compose.local-ollama.yml up -d --build
```

Интерфейс: http://localhost:3000. Ollama должна работать на хосте; адрес задается через `LOCAL_OLLAMA_BASE_URL`, модель — через `OLLAMA_MODEL`. Для модели в Docker: `docker compose --profile processing --profile docker-ollama up -d --build`. Без профиля `processing` принятые задачи ждут запуска обработчиков.

Секреты генерируются в `.env` и `.secrets`; существующие значения сохраняются. Новому окружению не нужны PostgreSQL, pgAdmin, учетные записи или S3. Guest API запускается в одном экземпляре и единолично записывает данные в `guest_data`; несколько пользователей работают через этот API одновременно.

## Проверки

```powershell
npm install
npm run build
npm test
npm run test:architecture
npm run test:compose
npm run test:processing
python tests/run_processors.py
```

Последние две команды используют отдельные тестовые окружения и искусственные документы. Браузерные проверки: `tests/guest-report.ui.ts`, `tests/guest-delimiters.ui.ts`, `tests/report-layout.ui.ts`; адрес задается через `TEST_BASE_URL`.

## Документация и восстановление

[Все отчеты по датам](reports/Оглавление.md).

[Карта документации](docs/README.md), [актуальная архитектура](docs/architecture.md), [прежние версии архитектуры](docs/history/README.md), [жизненный цикл](docs/guest-task-lifecycle.md), [контракт обработки](docs/processing-services-contract.md).

[Отчет об очистке](<reports/2026-12-03 — Очистка проекта до гостевой формы.md>), [архитектура и бизнес-правила для восстановления кабинета](docs/retired-functionality.md), [схема БД](docs/database-schema.md) и [сводка сохраненных данных](<reports/2026-12-03 — Сводка сохраненных данных после очистки проекта.md>). Отдельные архивы исходников, дампы и манифесты не хранятся.

Материалы в `reports`, датированные до 3 декабря 2026 года, сохранены как история предыдущих версий. Упомянутые в них локальные скриншоты, логи и сборки `.qa` удалены как временные материалы. Браузерные тесты создают свои артефакты заново. Исторические volumes PostgreSQL и прежнего файлового хранилища сохраняются отдельно и не подключаются к гостевому контуру.
