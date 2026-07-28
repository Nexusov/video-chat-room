# Video Chat Room

**Демо:** [https://shiza.foo](https://shiza.foo)


Браузерная видеокомната для общения до четырёх участников без регистрации.

Аудио и видео передаются напрямую между браузерами через WebRTC mesh. Socket.io используется для сигналинга, текстового чата и синхронизации состояния комнаты.

## О ветке `deploy`

Ветка `deploy` сохраняет ту же видеокомнату, протокол Socket.io, WebRTC-логику и серверное хранилище комнат, что и [`main`](https://github.com/Nexusov/video-chat-room/tree/main). Различие находится не в пользовательских функциях, а в способе соединения приложений, HTTP-маршрутизации и составе production-сервера.

### Техническое отличие от `main`

#### 1. Подключение Socket.io на клиенте

В `main` клиент вызывает Socket.io без явного URL:

```js
socketFactory(socketOptions);
```

Поэтому браузер подключается к тому же origin, с которого загружено React-приложение.

В `deploy` клиент дополнительно читает:

```js
import.meta.env.VITE_SOCKET_SERVER_URL
```

Если переменная задана, Socket.io получает отдельный публичный URL:

```js
socketFactory(socketServerUrl, socketOptions);
```

Это позволяет открыть frontend с одного домена, а Socket.io backend разместить на другом. Если переменная не задана, код сохраняет same-origin fallback.

`VITE_SOCKET_SERVER_URL` встраивается Vite во время сборки frontend. Изменение URL требует новой frontend-сборки.

#### 2. Production-сервер

В `main` Node.js отвечает сразу за две части приложения:

- запускает Express и Socket.io;
- проверяет наличие `client/dist/index.html`;
- раздаёт статические файлы из `client/dist`;
- возвращает `index.html` для прямых переходов на frontend-маршруты;
- возвращает JSON 404 для остальных неизвестных запросов.

Из-за этого production backend ветки `main` не запускается без готовой React-сборки.

В `deploy` backend не импортирует файловую систему и не знает о `client/dist`. Он предоставляет только:

- Socket.io;
- `GET /health`;
- JSON 404 для неизвестных HTTP-маршрутов;
- серверную логику комнат.

Раздача React-сборки и SPA fallback находятся вне Node.js-приложения.

#### 3. CORS

В `main` production работает по схеме same-origin, поэтому Socket.io создаётся без отдельной CORS-конфигурации. `CLIENT_ORIGIN` используется только для development-клиента, который запускается отдельно от backend.

В `deploy` Socket.io всегда получает:

```js
cors: {
  origin: runtimeConfig.clientOrigin,
  methods: ['GET', 'POST'],
}
```

Значение берётся из `CLIENT_ORIGIN`. Оно должно точно совпадать с origin опубликованного frontend, включая протокол и домен.

#### 4. Runtime-конфигурация

`main` использует:

- `PORT`;
- `NODE_ENV`;
- `CLIENT_ORIGIN` для development;
- `CLIENT_DIST_PATH` для поиска production-сборки;
- вычисляемые `isProduction` и `clientDistPath`.

`deploy` использует более узкую серверную конфигурацию:

- `PORT`;
- `NODE_ENV`;
- `CLIENT_ORIGIN`.

`CLIENT_DIST_PATH` отсутствует, потому что backend не читает frontend-файлы.

#### 5. Маршрутизация

В `main` маршрут вида:

```text
/room/<room-id>
```

обслуживается Express-сервером: для HTML-запроса он возвращает `client/dist/index.html`, после чего маршрут разбирает React Router.

В `deploy` backend не обрабатывает frontend-маршруты. Платформа, раздающая `client/dist`, должна самостоятельно возвращать `index.html` для неизвестных путей.

#### 6. Сборка и публикация

Корневые npm-скрипты в обеих ветках одинаковы, но production-процесс различается.

В `main` frontend-сборка является частью единого серверного приложения:

```text
React build → client/dist → Express + Socket.io → один публичный origin
```

В `deploy` части приложения независимы:

```text
React build → frontend hosting → frontend origin
Node.js + Socket.io → backend hosting → backend origin
```

Frontend можно пересобрать и опубликовать без перезапуска backend. Backend можно обновить без повторной публикации `client/dist`, пока публичный Socket.io URL и протокол событий остаются совместимыми.

 `deploy` — не отдельная версия продукта, а другой production-адаптер: клиент умеет обращаться к внешнему Socket.io URL, а сервер работает как самостоятельный signaling backend без раздачи React-приложения.

## Основные возможности

- создание комнаты с уникальной ссылкой;
- вход по прямой ссылке после ввода имени;
- до четырёх участников в комнате;
- P2P-видеосвязь через WebRTC;
- включение и выключение микрофона;
- физическое отключение камеры с остановкой видеодорожки;
- вход без камеры, микрофона или разрешений на устройства;
- общий чат с историей на время жизни комнаты;
- системные сообщения о входе и выходе участников;
- синхронизация списка участников и состояния устройств;
- обработка заполненной комнаты, потери соединения, отсутствия WebRTC и блокировки autoplay;
- хранение состояния в памяти сервера без базы данных, аккаунтов и browser storage.

## Требования к окружению

- Node.js `20.19+` или `22.13+`;
- актуальная версия Chrome, Firefox или Edge;
- ширина экрана от 1024 px;
- HTTPS для доступа к камере и микрофону;
- frontend-хостинг с поддержкой SPA fallback;
- backend-хостинг с поддержкой HTTP и WebSocket.

## Технологии

### Frontend

- React;
- Vite;
- React Router;
- Socket.io Client;
- WebRTC;
- SCSS Modules;
- Vitest;
- Testing Library.

### Backend

- Node.js;
- Express;
- Socket.io;
- in-memory хранилище комнат;
- Vitest;
- Socket.io Client для интеграционных тестов.

Проект написан на JavaScript ES6+ и организован как npm-workspaces монорепозиторий.

## Как это работает

### WebRTC

Каждый браузер создаёт отдельное `RTCPeerConnection` для каждого удалённого участника.

При четырёх участниках существует шесть P2P-соединений, а каждый клиент поддерживает до трёх peer connections.

Чтобы избежать одновременного создания offer с обеих сторон, offer создаёт только новый участник — отдельно для каждого клиента, уже находящегося в комнате.

ICE candidates, полученные до установки `remoteDescription`, сохраняются в очереди соответствующего peer и применяются после установки удалённого SDP.

### Socket.io

Socket.io используется для:

- входа и выхода из комнаты;
- передачи SDP offer/answer;
- передачи ICE candidates;
- синхронизации участников;
- синхронизации состояния камеры и микрофона;
- сообщений чата;
- системных сообщений.

Frontend подключается к публичному Socket.io URL из `VITE_SOCKET_SERVER_URL`. Backend принимает browser origin, указанный в `CLIENT_ORIGIN`.

Автоматическое переподключение отключено. После потери соединения пользователь возвращается в комнату вручную.

### Состояние сервера

Комнаты хранятся в `Map` одного Node.js-процесса.

Сервер хранит участников, состояние их устройств и историю сообщений. После выхода последнего участника комната и её история удаляются.

## Структура проекта

```text
.
├── client/
│   └── src/
│       ├── app/                  запуск приложения и маршрутизация
│       ├── pages/                страницы приложения
│       ├── widgets/              крупные UI-блоки комнаты
│       ├── features/
│       │   ├── local-media/      жизненный цикл камеры и микрофона
│       │   └── room-session/     координация Socket.io и WebRTC
│       └── shared/               API, UI, config, utils и WebRTC helpers
│
├── server/
│   └── src/
│       ├── config/               runtime-конфигурация
│       ├── constants/            события и лимиты
│       ├── services/             управление комнатами
│       ├── socket/               Socket.io handlers
│       └── validation/           валидация входящих payload
│
├── prds/video-chat-room/         PRD, TDD и план реализации
├── .env.example
├── AGENTS.md
├── package.json
├── package-lock.json
└── README.md
```

## Переменные окружения

```dotenv
PORT=3001
CLIENT_ORIGIN=https://shiza.foo
VITE_SOCKET_SERVER_URL=https://backend.example.com
```

| Переменная | Где используется | Назначение |
| --- | --- | --- |
| `PORT` | Backend | Порт Node.js-сервера |
| `CLIENT_ORIGIN` | Backend | Точный origin frontend, которому разрешено подключение к Socket.io |
| `VITE_SOCKET_SERVER_URL` | Frontend build | Публичный URL Socket.io backend |

Значения URL указываются без завершающего `/`.

`VITE_SOCKET_SERVER_URL` является build-time переменной Vite: после её изменения frontend необходимо пересобрать.

Не добавляйте `.env` в Git.

## Команды

Все команды выполняются из корня репозитория.

| Команда | Назначение |
| --- | --- |
| `npm run dev` | Запуск development-окружения |
| `npm run lint` | Проверка кода линтером |
| `npm test` | Запуск автоматических тестов |
| `npm run build` | Production-сборка frontend и проверка backend |
| `npm start` | Запуск production backend |

## Развёртывание

Frontend и backend размещаются независимо друг от друга.

### Frontend

```bash
npm ci
npm run build --workspace client
```

Результат сборки находится в `client/dist`.

Frontend-хостинг должен:

- раздавать содержимое `client/dist`;
- возвращать `index.html` для неизвестных frontend-маршрутов;
- передавать `VITE_SOCKET_SERVER_URL` во время сборки;
- работать по HTTPS.

### Backend

```bash
npm ci
npm run build --workspace server
npm start
```

Backend должен:

- получать точный frontend origin через `CLIENT_ORIGIN`;
- принимать HTTP и WebSocket-соединения;
- предоставлять маршрут `GET /health`;
- работать по HTTPS/WSS через hosting platform или reverse proxy.

Backend не раздаёт React-приложение и не зависит от наличия `client/dist`.

Комнаты хранятся в памяти процесса, поэтому backend должен запускаться в одном экземпляре. Для горизонтального масштабирования потребуются общее хранилище состояния и согласованная маршрутизация Socket.io-соединений.

## Проверка после развёртывания

```bash
npm run lint
npm test
npm run build
```

После публикации достаточно вручную проверить основные сценарии:

- frontend открывается по прямой ссылке;
- `/room/<room-id>` не возвращает 404 после обновления страницы;
- frontend устанавливает Socket.io-соединение с backend;
- два пользователя входят в одну комнату;
- работают камера, микрофон и чат;
- `GET /health` возвращает `{"status":"ok"}`.

Это не checklist выполнения задания, а минимальная smoke-проверка инфраструктуры.

## Известные ограничения

- TURN-сервер не используется, поэтому за строгим NAT или корпоративным firewall некоторые P2P-соединения могут не установиться.
- Перезапуск backend завершает активные комнаты и удаляет историю.
- Горизонтальное масштабирование без общего хранилища не поддерживается.
- История сообщений хранится до удаления комнаты.
- Ограничение частоты событий не реализовано.
- Комната доступна любому пользователю, получившему ссылку.
- Авторизация и роли не предусмотрены.
- Мобильная версия, демонстрация экрана, запись звонка, выбор устройства, файлы, личные сообщения и автоматическое переподключение не реализованы.

## Документация

- [PRD](./prds/video-chat-room/prd-video-chat-room.md) — продуктовые требования;
- [TDD](./prds/video-chat-room/design-video-chat-room.md) — архитектура и технические решения;
- [Implementation Plan](./prds/video-chat-room/impl-video-chat-room.md) — план реализации.
