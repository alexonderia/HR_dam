# Подготовка гостевого окружения

Скопируйте `.env.example` в `.env` и выполните `npm run prepare:environment`. Скрипт создает отсутствующие пароли RabbitMQ и RSA-пары `guest-job` и `guest-cookie`. Существующие ключи и значения `.env` сохраняются.

Для модели на хосте:

```powershell
docker compose --profile processing -f docker-compose.yml -f docker-compose.local-ollama.yml up -d --build
```

Для Mac добавьте `-f docker-compose.mac.yml`; Ollama запускается на хосте заранее. Для модели в Docker используйте профили `processing` и `docker-ollama` основного Compose-файла.

`APP_ORIGIN` должен соответствовать адресу браузера. Для локального HTTP разрешены loopback-имена на настроенном порту; вне localhost требуется HTTPS. Только frontend публикует порт. Volume `guest_data` создаётся автоматически; `rabbitmq-init` должен завершиться с кодом 0. Guest API запускается строго в одном экземпляре, поскольку JSON-состояние защищается внутри одного процесса. Для запуска Node вне Docker каталог задаёт `GUEST_DATA_DIR` (по умолчанию `var/guest`).

```powershell
docker compose ps -a
docker compose logs guest-api rabbitmq-init
docker compose stop
```

Старые volumes PostgreSQL, pgAdmin и постоянный bucket сохраняются для восстановления кабинета сотрудников.

Срок результата задаёт `GUEST_RESULT_TTL_MS=172800000` (48 часов). Он отсчитывается от завершения задачи независимо от суточного ограничения обработки. Browser IndexedDB сохраняет полученные отчёты; серверная копия удаляется после подтверждения. При обновлении старого окружения сначала перенесите ещё действующие гостевые данные, затем уберите SeaweedFS из запуска. Постоянные данные прежнего кабинета не удаляются.
