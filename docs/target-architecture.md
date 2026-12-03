# Архитектура гостевого приложения

Актуально на 3 декабря 2026 года. [Предыдущая версия с S3](history/s3/target-architecture.md) сохранена для истории.

Рабочая архитектура описана в [текущей реализации](architecture.md): браузер → Nginx → Guest API → RabbitMQ → parser/evaluator → внутренний API. Готовый отчёт сохраняется в IndexedDB браузера. Guest API использует локальный Docker volume для временных файлов и JSON-состояния; evaluator обращается к Ollama. Один процесс Guest API обслуживает нескольких пользователей и единолично изменяет volume. S3, SQLite, PostgreSQL и контур сотрудников в запуске отсутствуют.

Границы хранения и удаления определены в [жизненном цикле](guest-task-lifecycle.md), формат сообщений — в [контракте обработки](processing-services-contract.md).
