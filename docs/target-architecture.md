# Архитектура гостевого приложения

Рабочая архитектура описана в [текущей реализации](architecture.md): браузер → Nginx → guest-api → RabbitMQ → parser/evaluator → внутренний API. Guest API хранит временные данные в S3, evaluator использует Ollama. Контур сотрудников и PostgreSQL исключены из запуска.

Границы хранения и удаления определены в [жизненном цикле](guest-task-lifecycle.md), формат сообщений — в [контракте обработки](processing-services-contract.md).
