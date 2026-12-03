# Подготовка гостевого окружения

Скопируйте `.env.example` в `.env` и выполните `npm run prepare:environment`. Скрипт создает отсутствующие пароли RabbitMQ, ключи S3, RSA-пары `guest-job` и `guest-cookie`, конфигурацию SeaweedFS. Существующие ключи и значения `.env` сохраняются.

Для модели на хосте:

```powershell
docker compose --profile processing -f docker-compose.yml -f docker-compose.local-ollama.yml up -d --build
```

Для Mac добавьте `-f docker-compose.mac.yml`; Ollama запускается на хосте заранее. Для модели в Docker используйте профили `processing` и `docker-ollama` основного Compose-файла.

`APP_ORIGIN` должен соответствовать адресу браузера. Для локального HTTP разрешены loopback-имена на настроенном порту; вне localhost требуется HTTPS. Только frontend публикует порт. Bucket `guest-temporary` и очереди создаются автоматически; `s3-init` и `rabbitmq-init` должны завершиться с кодом 0.

```powershell
docker compose ps -a
docker compose logs guest-api rabbitmq-init s3-init
docker compose stop
```

Старые volumes PostgreSQL, pgAdmin и постоянный bucket сохраняются для восстановления кабинета сотрудников.
