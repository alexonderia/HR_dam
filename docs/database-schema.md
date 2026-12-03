# Схема постоянной базы для восстановления кабинета

Описание схемы PostgreSQL 16 на 3 декабря 2026 года, после миграций V1–V8. В базе 14 прикладных таблиц и служебная `flyway_schema_history`. Приведены определения полей, ограничений и индексов без содержимого записей. Текущая гостевая версия эту базу не использует.

## Связи и основные ограничения

- `clusters` → `profiles` → `profile_ratings` ← `resumes` ← `candidates`.
- Один кандидат имеет не более одного текущего резюме: `resumes.candidate_id` уникален. Каждый файл связан не более чем с одним текущим резюме: `resumes.file_id` уникален.
- `files` хранит адрес объекта S3, а не байты документа. Пара `(bucket, object_key)` уникальна.
- `profile_ratings` содержит не более одной текущей оценки на пару резюме и профиля; балл находится между 0 и 100.
- `resume_cluster_assessments` хранит снимок требований для пары резюме и кластера. `resume_rating_history` хранит прежние оценки при переоценке; повторное применение одного задания не создает второй архив.
- `candidate_blacklist` сопоставляется по телефону или нормализованному полному ФИО; внешнего ключа на кандидата нет.
- `users` → `sessions`; отзыв сессии хранится в `revoked_at`. Поля `resume_events.actor_id` и `recipient_id` не имеют внешних ключей.
- `processing_tasks` → `processing_outbox`; JSON состояния допускает только `mode=authorized`. Гостевые задачи остаются во временном S3.
- Телефон кандидата уникален, но допускает NULL; неизвестные имя, фамилия и телефон не заменяются фиктивными значениями. Телефон и ФИО из черного списка обязательны согласно его полям.
- Поле `clusters.track` имеет тип `varchar(20)`, но список значений не закреплен CHECK. При восстановлении не следует придумывать дополнительные допустимые значения или ограничения.

Связанные [архитектура и бизнес-правила](retired-functionality.md) объясняют транзакции, статусы, идентификацию кандидатов и обработку результатов.

## Таблицы

### `candidate_blacklist`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `phone` | `character varying(20)` | да | — |
| `last_name` | `character varying(100)` | да | — |
| `first_name` | `character varying(100)` | да | — |
| `middle_name` | `character varying(100)` | нет | — |
| `company_name` | `character varying(255)` | да | — |
| `is_active` | `boolean` | да | `true` |

Ограничения:

- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE INDEX candidate_blacklist_active_identity_idx ON public.candidate_blacklist USING btree (phone, last_name, first_name, middle_name) WHERE (is_active = true)`.
- `CREATE UNIQUE INDEX candidate_blacklist_pkey ON public.candidate_blacklist USING btree (id)`.

### `candidates`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `phone` | `character varying(20)` | нет | — |
| `last_name` | `character varying(100)` | нет | — |
| `first_name` | `character varying(100)` | нет | — |
| `middle_name` | `character varying(100)` | нет | — |
| `created_at` | `timestamp with time zone` | да | — |
| `updated_at` | `timestamp with time zone` | да | — |
| `contact_provenance` | `jsonb` | да | `'{}'::jsonb` |

Ограничения:

- `UNIQUE (phone)`.
- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE INDEX candidates_normalized_name_idx ON public.candidates USING btree (lower(replace((last_name)::text, 'ё'::text, 'е'::text)), lower(replace((first_name)::text, 'ё'::text, 'е'::text)), lower(replace((COALESCE(middle_name, ''::character varying))::text, 'ё'::text, 'е'::text)))`.
- `CREATE UNIQUE INDEX candidates_phone_key ON public.candidates USING btree (phone)`.
- `CREATE UNIQUE INDEX candidates_pkey ON public.candidates USING btree (id)`.

### `clusters`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `name` | `character varying(255)` | да | — |
| `track` | `character varying(20)` | да | — |
| `comment` | `text` | нет | — |
| `is_active` | `boolean` | да | `true` |

Ограничения:

- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX clusters_pkey ON public.clusters USING btree (id)`.

### `files`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `bucket` | `character varying(255)` | да | — |
| `object_key` | `text` | да | — |
| `file_name` | `text` | да | — |
| `mime_type` | `character varying(100)` | нет | — |
| `size_bytes` | `bigint` | нет | — |
| `file_sha256` | `character(64)` | нет | — |
| `created_at` | `timestamp with time zone` | да | — |

Ограничения:

- `UNIQUE (bucket, object_key)`.
- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX files_bucket_object_key_key ON public.files USING btree (bucket, object_key)`.
- `CREATE UNIQUE INDEX files_pkey ON public.files USING btree (id)`.

### `flyway_schema_history`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `installed_rank` | `integer` | да | — |
| `version` | `character varying(50)` | нет | — |
| `description` | `character varying(200)` | да | — |
| `type` | `character varying(20)` | да | — |
| `script` | `character varying(1000)` | да | — |
| `checksum` | `integer` | нет | — |
| `installed_by` | `character varying(100)` | да | — |
| `installed_on` | `timestamp without time zone` | да | `now()` |
| `execution_time` | `integer` | да | — |
| `success` | `boolean` | да | — |

Ограничения:

- `PRIMARY KEY (installed_rank)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX flyway_schema_history_pk ON public.flyway_schema_history USING btree (installed_rank)`.
- `CREATE INDEX flyway_schema_history_s_idx ON public.flyway_schema_history USING btree (success)`.

### `processing_outbox`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `task_id` | `uuid` | да | — |
| `message` | `jsonb` | да | — |
| `published_at` | `timestamp with time zone` | нет | — |
| `created_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `PRIMARY KEY (id)`.
- `FOREIGN KEY (task_id) REFERENCES processing_tasks(id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE INDEX processing_outbox_pending ON public.processing_outbox USING btree (created_at) WHERE (published_at IS NULL)`.
- `CREATE UNIQUE INDEX processing_outbox_pkey ON public.processing_outbox USING btree (id)`.

### `processing_tasks`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `state` | `jsonb` | да | — |
| `version` | `bigint` | да | `1` |
| `created_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `PRIMARY KEY (id)`.
- `CHECK (((state ->> 'mode'::text) = 'authorized'::text))`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX processing_tasks_pkey ON public.processing_tasks USING btree (id)`.

### `profile_ratings`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `resume_id` | `uuid` | да | — |
| `profile_id` | `uuid` | да | — |
| `score` | `numeric(5,2)` | да | — |
| `matched_keywords` | `jsonb` | нет | — |
| `triggered_stop_factors` | `jsonb` | нет | — |
| `details` | `jsonb` | нет | — |
| `explanation` | `text` | нет | — |
| `calculated_at` | `timestamp with time zone` | да | — |

Ограничения:

- `PRIMARY KEY (id)`.
- `FOREIGN KEY (profile_id) REFERENCES profiles(id)`.
- `FOREIGN KEY (resume_id) REFERENCES resumes(id)`.
- `UNIQUE (resume_id, profile_id)`.
- `CHECK (((score >= (0)::numeric) AND (score <= (100)::numeric)))`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX profile_ratings_pkey ON public.profile_ratings USING btree (id)`.
- `CREATE UNIQUE INDEX profile_ratings_resume_id_profile_id_key ON public.profile_ratings USING btree (resume_id, profile_id)`.

### `profiles`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `cluster_id` | `uuid` | да | — |
| `position_name` | `character varying(255)` | да | — |
| `education` | `text` | нет | — |
| `experience` | `text` | нет | — |
| `keywords` | `text[]` | нет | — |
| `stop_factors` | `text[]` | нет | — |
| `comment` | `text` | нет | — |
| `is_active` | `boolean` | да | `true` |

Ограничения:

- `FOREIGN KEY (cluster_id) REFERENCES clusters(id)`.
- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE INDEX profiles_cluster_id_idx ON public.profiles USING btree (cluster_id)`.
- `CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id)`.

### `resume_cluster_assessments`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `resume_id` | `uuid` | да | — |
| `cluster_id` | `uuid` | да | — |
| `requirements` | `jsonb` | да | — |
| `assessed_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `FOREIGN KEY (cluster_id) REFERENCES clusters(id) ON DELETE CASCADE`.
- `PRIMARY KEY (resume_id, cluster_id)`.
- `FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX resume_cluster_assessments_pkey ON public.resume_cluster_assessments USING btree (resume_id, cluster_id)`.

### `resume_events`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `resume_id` | `uuid` | да | — |
| `event_type` | `character varying(50)` | да | — |
| `actor_id` | `uuid` | нет | — |
| `recipient_id` | `uuid` | нет | — |
| `message` | `text` | нет | — |
| `created_at` | `timestamp with time zone` | да | — |
| `analysis_duration_ms` | `integer` | нет | — |

Ограничения:

- `CHECK ((analysis_duration_ms >= 0))`.
- `CHECK (((event_type)::text = ANY ((ARRAY['uploaded'::character varying, 'replaced'::character varying, 'replacement_rejected'::character varying, 'scored'::character varying, 'scoring_failed'::character varying, 'status_changed'::character varying, 'contacts_recovered'::character varying])::text[])))`.
- `PRIMARY KEY (id)`.
- `FOREIGN KEY (resume_id) REFERENCES resumes(id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX resume_events_pkey ON public.resume_events USING btree (id)`.
- `CREATE INDEX resume_events_resume_created_idx ON public.resume_events USING btree (resume_id, created_at)`.

### `resume_rating_history`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `resume_id` | `uuid` | да | — |
| `replacement_job_id` | `uuid` | да | — |
| `ratings` | `jsonb` | да | — |
| `assessments` | `jsonb` | да | — |
| `archived_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `PRIMARY KEY (id)`.
- `FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE CASCADE`.
- `UNIQUE (resume_id, replacement_job_id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX resume_rating_history_pkey ON public.resume_rating_history USING btree (id)`.
- `CREATE UNIQUE INDEX resume_rating_history_resume_id_replacement_job_id_key ON public.resume_rating_history USING btree (resume_id, replacement_job_id)`.
- `CREATE INDEX resume_rating_history_resume_idx ON public.resume_rating_history USING btree (resume_id, archived_at)`.

### `resumes`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `candidate_id` | `uuid` | да | — |
| `file_id` | `uuid` | да | — |
| `status` | `character varying(20)` | да | — |
| `scoring_status` | `character varying(20)` | да | — |
| `created_at` | `timestamp with time zone` | да | — |
| `updated_at` | `timestamp with time zone` | да | — |
| `contact_extraction` | `jsonb` | нет | — |

Ограничения:

- `FOREIGN KEY (candidate_id) REFERENCES candidates(id)`.
- `UNIQUE (candidate_id)`.
- `FOREIGN KEY (file_id) REFERENCES files(id)`.
- `UNIQUE (file_id)`.
- `PRIMARY KEY (id)`.
- `CHECK (((scoring_status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'completed'::character varying, 'failed'::character varying])::text[])))`.
- `CHECK (((status)::text = ANY ((ARRAY['in_work'::character varying, 'in_process'::character varying, 'historical'::character varying])::text[])))`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX resumes_candidate_id_key ON public.resumes USING btree (candidate_id)`.
- `CREATE UNIQUE INDEX resumes_file_id_key ON public.resumes USING btree (file_id)`.
- `CREATE UNIQUE INDEX resumes_pkey ON public.resumes USING btree (id)`.
- `CREATE INDEX resumes_scoring_queue_idx ON public.resumes USING btree (scoring_status, updated_at)`.

### `sessions`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `user_id` | `uuid` | да | — |
| `expires_at` | `timestamp with time zone` | да | — |
| `revoked_at` | `timestamp with time zone` | нет | — |
| `created_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `PRIMARY KEY (id)`.
- `FOREIGN KEY (user_id) REFERENCES users(id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE INDEX sessions_expiry ON public.sessions USING btree (expires_at)`.
- `CREATE UNIQUE INDEX sessions_pkey ON public.sessions USING btree (id)`.

### `users`

| Поле | Тип PostgreSQL | Обязательно | По умолчанию |
| --- | --- | --- | --- |
| `id` | `uuid` | да | — |
| `login` | `character varying(255)` | да | — |
| `display_name` | `character varying(255)` | да | — |
| `password_hash` | `text` | да | — |
| `is_active` | `boolean` | да | `true` |
| `created_at` | `timestamp with time zone` | да | `now()` |

Ограничения:

- `UNIQUE (login)`.
- `PRIMARY KEY (id)`.

Индексы, включая создаваемые ограничениями:

- `CREATE UNIQUE INDEX users_login_key ON public.users USING btree (login)`.
- `CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)`.

## История изменения схемы

| Версия | Смысл изменения |
| --- | --- |
| V1 | Кластеры, профили, кандидаты, черный список, файлы, резюме, оценки и события |
| V2 | Индексы нормализованного ФИО, очереди оценки и истории событий |
| V3 | Неизвестные телефон, фамилия и имя кандидата допускают NULL |
| V4 | Продолжительность анализа в событиях |
| V5 | Снимки требований кластера |
| V6 | Происхождение контактов и событие восстановления контактов |
| V7 | Пользователи, сессии, постоянные задачи и транзакционный outbox |
| V8 | Архив прежних оценок и снимков требований при переоценке |

При восстановлении рядом с существующей базой сначала проверяют ее фактическую схему и историю Flyway. Описание не является SQL-миграцией и не изменяет базу. Повторное создание уже существующих таблиц и переписывание примененных миграций не требуется.
