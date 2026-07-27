# Technical Design Document — Video Chat Room

## 1. Overview / Контекст

### 1.1. Цель

Создать браузерную видеочат-комнату на русском языке для группы до четырёх участников: вход без регистрации по ссылке, mesh-аудио/видео через native WebRTC, общий текстовый чат и сведения о составе комнаты через Socket.io.

Источник требований: [`prd-video-chat-room.md`](./prd-video-chat-room.md), версия 1.0. Этот документ определяет способ реализации требований PRD и ограничений корневого `AGENTS.md`.

### 1.2. Обязательные ограничения

- один npm-workspaces монорепозиторий с workspace-пакетами `client` и `server`;
- JavaScript ES6+, React + Vite, Node.js + Express, Socket.io, native WebRTC;
- WebRTC mesh: отдельный `RTCPeerConnection` для каждого удалённого участника;
- комнаты, участники и история хранятся только в памяти одного серверного процесса;
- до четырёх участников, без ролей и авторизации;
- без БД, Redis, JWT, browser storage, автоматического переподключения, SFU и TURN;
- production работает с одного origin: Express раздаёт клиентскую сборку и SPA fallback для прямых URL комнат;
- целевые браузеры — desktop Chrome, Firefox и Edge 100+ при ширине экрана от 1024 px;
- HTTPS обязателен вне `localhost`;
- интерфейс только на русском языке.

### 1.3. Принятые решения для неуточнённых деталей

- URL комнаты: `/room/:roomId`.
- Новый `roomId` генерируется в браузере через `crypto.randomUUID()` и проходит одинаковую клиентскую и серверную проверку: 1–64 символа из `A–Z`, `a–z`, `0–9`, `_`, `-`. Любой валидный неизвестный ID создаёт новую комнату при успешном входе.
- Имя после `trim()` содержит 1–30 символов: Unicode-буквы и цифры, между группами разрешены одиночные пробелы и дефисы. Остальные символы отклоняются с понятной ошибкой; имя не обрезается молча.
- Сообщение после `trim()` содержит 1–1000 символов. Ограничение защищает память и размер Socket.io payload, но история не обрезается в течение жизни комнаты.
- Текст хранится как plain text. Сервер валидирует, но не HTML-кодирует строки; React выводит их только как text children, без `dangerouslySetInnerHTML`, что исключает исполнение разметки и двойное экранирование.
- Серверные временные метки передаются как целое число Unix epoch в миллисекундах; клиент отображает локальное время через `Intl.DateTimeFormat` в формате `HH:MM`.
- Публичный STUN: `stun:stun.l.google.com:19302`. Ошибка отдельной ICE-пары не завершает комнату.

## 2. Current Architecture & Codebase Summary

### 2.1. Исходное состояние

Репозиторий является greenfield-заготовкой: frontend, backend, зависимости, конфигурации и тесты отсутствуют. Git-метаданные в доступной рабочей папке отсутствуют, поэтому аудит отслеживаемых файлов и истории выполнить нельзя.

```mermaid
flowchart LR
    A[AGENTS.md] --> D[Проектные ограничения]
    P[PRD] --> R[Продуктовые требования]
    DR[prd-design.mdc] --> T[Структура TDD]
    TR[prd-tasks.mdc] --> I[Структура плана]
    D --> G[Greenfield implementation]
    R --> G
    T --> G
    I --> G
```

### 2.2. Просмотренные файлы

| Путь                                          | Содержимое и назначение                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                   | Стек, архитектура, WebRTC/Socket.io/media lifecycle, тесты, workflow и финальный аудит.                                                                                                           |
| `prds/video-chat-room/prd-video-chat-room.md` | PRD 1.0: 13 user stories, 40 функциональных требований, non-goals и технические ограничения.                                                                                                      |
| `prds/video-chat-room/rules/prd-design.mdc`   | Обязательная структура TDD из 14 разделов.                                                                                                                                                        |
| `prds/video-chat-room/rules/prd-tasks.mdc`    | Правила атомарного implementation plan. Исходный файл заканчивается внутри примера, поэтому используются все сохранившиеся правила: чекбоксы, задачи 0.25–1 дня, зависимости и ссылки на PRD/TDD. |
| `client/`                                     | Пусто.                                                                                                                                                                                            |
| `server/`                                     | Пусто.                                                                                                                                                                                            |

## 3. Proposed Architecture / High-Level Design

### 3.1. Монорепозиторий

```text
.
├── client/
│   ├── src/
│   │   ├── app/
│   │   ├── pages/
│   │   ├── widgets/
│   │   ├── features/
│   │   ├── shared/
│   │   └── main.jsx
│   └── package.json
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── constants/
│   │   ├── services/
│   │   ├── socket/
│   │   ├── validation/
│   │   └── index.js
│   └── package.json
├── prds/
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

### 3.2. Схема взаимодействия

```mermaid
flowchart TB
    subgraph Browser A
        UIA[React UI]
        SA[Room session service]
        MA[Local media service]
        PCA[Map remoteId to RTCPeerConnection]
        UIA --> SA
        UIA --> MA
        SA --> PCA
        MA --> PCA
    end

    subgraph Browser B
        UIB[React UI]
        SB[Room session service]
        MB[Local media service]
        PCB[Map remoteId to RTCPeerConnection]
        UIB --> SB
        UIB --> MB
        SB --> PCB
        MB --> PCB
    end

    subgraph Node process
        EX[Express static + SPA fallback]
        IO[Socket.io gateway]
        RS[Room service]
        RM[(Map rooms)]
        IO --> RS --> RM
    end

    UIA -->|HTTP assets| EX
    UIB -->|HTTP assets| EX
    SA <-->|signaling, chat, state| IO
    SB <-->|signaling, chat, state| IO
    PCA <-->|DTLS-SRTP media P2P| PCB
    PCA -. ICE discovery .-> STUN[Google STUN]
    PCB -. ICE discovery .-> STUN
```

### 3.3. Границы ответственности

- Express отвечает только за health endpoint, production static assets и SPA fallback.
- Socket.io является единственным транспортом сигналинга, чата, состава комнаты и медиасостояний.
- Room service является единственным владельцем серверного состояния и атомарного лимита комнаты.
- `room-session` управляет одним сокетом, peer/stream/candidate maps и listener lifecycle.
- `local-media` независимо получает аудио и видео, управляет tracks и отдаёт фактические состояния.
- React хранит только сериализуемое представление UI. Сокет, `MediaStream` и `RTCPeerConnection` находятся в lifecycle-managed service/refs.

## 4. Components & Interfaces

### 4.1. Корневые инструменты

| Компонент           | Ответственность                                                  |
| ------------------- | ---------------------------------------------------------------- |
| root `package.json` | Workspaces, единые `dev`, `lint`, `test`, `build`, `start`.      |
| ESLint              | Проверка JavaScript/JSX обоих workspace.                         |
| Vitest              | Unit/frontend tests и Socket.io integration tests.               |
| `concurrently`      | Одновременный Vite dev server и Node server одной root-командой. |

### 4.2. Server

| Компонент                           | Ответственность                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `config/runtimeConfig.js`           | `PORT`, client dist path, допустимый CORS origin в development.                   |
| `constants/socketEvents.js`         | Единственное серверное объявление имён событий и error codes.                     |
| `validation/*`                      | Чистые валидаторы room ID, display name, message, SDP, ICE и media-state payload. |
| `services/roomService.js`           | `Map` комнат; синхронные join/remove/update/addMessage/findTarget операции.       |
| `socket/registerRoomHandlers.js`    | Join/leave/chat/media/signaling handlers, acknowledgements и broadcasting.        |
| `socket/removeSocketParticipant.js` | Идемпотентный общий путь explicit leave и disconnect.                             |
| `createServer.js`                   | Создание тестируемых Express/HTTP/Socket.io экземпляров без прослушивания порта.  |
| `index.js`                          | Production entry point и graceful shutdown.                                       |

Проверка размера комнаты и вставка участника выполняются одной синхронной функцией `joinRoom`; внутри неё нет `await`. Один socket не может одновременно состоять более чем в одной комнате и не может выполнить повторный join без cleanup.

### 4.3. Client

| Компонент                    | Ответственность                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| `app/App.jsx`                | Маршруты `/` и `/room/:roomId`, in-memory pending-name context.                             |
| `pages/HomePage`             | Ввод имени, создание UUID комнаты, переход без полного reload.                              |
| `pages/RoomPage`             | Name gate для прямой ссылки и отображение состояний room session.                           |
| `features/local-media`       | Независимый audio/video acquisition, track lifecycle, фактические статусы и предупреждения. |
| `features/room-session`      | Socket.io + WebRTC orchestration и публичный hook/controller для UI.                        |
| `shared/api/createSocket.js` | Socket.io client с `reconnection: false`.                                                   |
| `shared/lib/webrtc/*`        | Создание peer connection, sender/transceiver setup, pending ICE flush.                      |
| `widgets/VideoGrid`          | 1–4 плитки, self-view, placeholder, имя и muted state.                                      |
| `widgets/RoomControls`       | Mic, camera, copy link, leave, enable sound.                                                |
| `widgets/ChatPanel`          | История, отправка, validation feedback и auto-scroll.                                       |
| `widgets/ParticipantsPanel`  | Актуальный список имён и media state.                                                       |
| `shared/ui/StatusView`       | Joining/full/server/unsupported/lost/leaving/left states.                                   |

Имя при создании передаётся через in-memory React context, а не storage. После reload память очищается, поэтому URL комнаты снова показывает форму имени, как требует PRD.

### 4.4. WebRTC peer lifecycle

- `peerConnections: Map<participantId, RTCPeerConnection>`;
- `remoteStreams: Map<participantId, MediaStream>`;
- `pendingIceCandidates: Map<participantId, RTCIceCandidateInit[]>`;
- `audioSenders: Map<participantId, RTCRtpSender>` и `videoSenders: Map<participantId, RTCRtpSender>` для стабильного `replaceTrack`;
- повторный запрос peer для одного ID возвращает существующий объект;
- новый участник создаёт offers только для `existingParticipants` из join ack;
- существующие участники создают peer/answer только при входящем offer;
- при создании peer всегда создаются ровно два transceiver `sendrecv` — audio и video; их sender получают доступные local tracks через `replaceTrack`, а при отсутствии track остаются с `null`, чтобы последующее включение устройства не требовало нового sender или renegotiation;
- входящий ICE до `remoteDescription` помещается в очередь; после успешного `setRemoteDescription` очередь последовательно очищается;
- ошибка одного `addIceCandidate` логируется как безопасная диагностическая ошибка и не прерывает остальные connections.

## 5. Data Model & DB Changes

БД, схема и миграции отсутствуют. Состояние существует только в одном процессе Node.js.

### 5.1. Room

```js
{
  id: 'url-safe-room-id',
  participants: Map,
  userMessages: [],
  systemMessages: [],
  nextMessageSequence: 1
}
```

### 5.2. Participant

```js
{
  id: 'socket-id',
  displayName: 'Алекс',
  audioEnabled: true,
  videoEnabled: true
}
```

Внутренний ID берётся только из `socket.id`, не принимается от клиента и не показывается пользователю. Одинаковые `displayName` разрешены.

### 5.3. User message

```js
{
  id: 'room-sequence-id',
  sequence: 3,
  kind: 'user',
  senderName: 'Алекс',
  text: 'Текст',
  createdAt: 1785171600000
}
```

### 5.4. System message

```js
{
  id: 'room-sequence-id',
  sequence: 4,
  kind: 'system',
  text: 'Алекс присоединился к комнате',
  createdAt: 1785171600500
}
```

User/system history хранится раздельно, как требует серверная модель, но при join объединяется и сортируется по `sequence`. После удаления последнего участника объект room и обе истории удаляются из `Map`.

## 6. API / Contracts

### 6.1. HTTP

| Метод и путь    | Ответ                                                           |
| --------------- | --------------------------------------------------------------- |
| `GET /health`   | `200 { "status": "ok" }`.                                       |
| `GET /assets/*` | Статические Vite assets в production.                           |
| `GET /*`        | `client/dist/index.html` в production, включая `/room/:roomId`. |

Stack trace и внутренние ошибки клиенту не возвращаются.

### 6.2. Общий acknowledgement

У каждого изменяющего состояние client event есть ack.

```js
// success
{ ok: true, data: {} }

// failure
{ ok: false, error: { code: 'ERROR_CODE', message: 'Русское сообщение' } }
```

Error codes централизованы: `VALIDATION_ERROR`, `ALREADY_JOINED`, `NOT_JOINED`, `ROOM_FULL`, `TARGET_NOT_FOUND`, `CROSS_ROOM_SIGNALING`, `UNSUPPORTED_SIGNAL`, `INTERNAL_ERROR`.

### 6.3. Socket.io events

| Направление / событие           | Payload                                               | Ack / назначение                                                                                                       |
| ------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| C→S `room:join`                 | `{ roomId, displayName, audioEnabled, videoEnabled }` | Success data: `{ selfParticipantId, existingParticipants, participants, messages }`; `ROOM_FULL` или validation error. |
| S→C `room:participant-joined`   | `{ participant, systemMessage }`                      | Уведомляет уже находящихся в комнате; новый участник не получает это событие отдельно.                                 |
| C→S `room:leave`                | `{}`                                                  | `{ ok: true }`; повторный leave также безопасно подтверждается без второго сообщения.                                  |
| S→C `room:participant-left`     | `{ participantId, participants, systemMessage }`      | Удаление remote peer/stream и обновление UI.                                                                           |
| C→S `participant:media-update`  | `{ audioEnabled, videoEnabled }`                      | Сервер принимает только оба boolean и обновляет canonical participant.                                                 |
| S→C `participant:media-updated` | `{ participantId, audioEnabled, videoEnabled }`       | Обновление плиток и списка у остальных, source ID формирует сервер.                                                    |
| C→S `chat:send`                 | `{ text }`                                            | Success data: `{ message }`; сервер trim/validate, timestamp и sender name берёт сам.                                  |
| S→C `chat:message`              | `{ message }`                                         | Доставка всем участникам комнаты, включая отправителя.                                                                 |
| C→S `webrtc:offer`              | `{ targetParticipantId, description }`                | Проверка membership/type/size/target; ack.                                                                             |
| S→C `webrtc:offer`              | `{ sourceParticipantId, description }`                | `sourceParticipantId` всегда берётся из socket.                                                                        |
| C→S `webrtc:answer`             | `{ targetParticipantId, description }`                | Проверка `description.type === 'answer'`; ack.                                                                         |
| S→C `webrtc:answer`             | `{ sourceParticipantId, description }`                | Relay только внутри одной комнаты.                                                                                     |
| C→S `webrtc:ice-candidate`      | `{ targetParticipantId, candidate }`                  | Проверка ICE object и target; ack.                                                                                     |
| S→C `webrtc:ice-candidate`      | `{ sourceParticipantId, candidate }`                  | Relay только внутри одной комнаты.                                                                                     |

Сервер никогда не принимает `roomId`, `senderId`, `senderName` или timestamp в chat/media/signaling payload после join. Текущая комната и sender определяются по `socket.id`. Target должен существовать в той же комнате; попытка межкомнатного сигналинга возвращает `CROSS_ROOM_SIGNALING` и ничего не пересылает.

Успешный acknowledgement для offer, answer или ICE candidate означает, что сервер проверил payload и membership, после чего попытался переслать сигнал в приватную Socket.io-комнату target. Он не является end-to-end подтверждением фактической доставки сигнала браузеру target.

SDP ограничивается 100 000 символов, ICE candidate — 4 096 символов; проверяются допустимые типы offer/answer и обязательные поля. Неизвестные поля игнорируются после построения нового canonical object. До прикладной валидации Socket.io ограничивает транспортный пакет значением `maxHttpBufferSize = 256 KiB` в development и production.

## 7. Data & Control Flows

### 7.1. Создание или вход

```mermaid
sequenceDiagram
    actor U as Пользователь
    participant UI as React UI
    participant M as Local media
    participant S as Socket.io server
    participant R as Room service

    U->>UI: Вводит имя и подтверждает
    UI->>UI: Проверяет WebRTC, roomId и имя
    UI->>M: Независимо запросить audio и video
    M-->>UI: Stream + фактические flags + warnings
    UI->>S: connect (reconnection=false)
    UI->>S: room:join
    S->>R: joinRoom sync
    alt Комната заполнена
        R-->>S: ROOM_FULL
        S-->>UI: reject ack
        UI->>M: Остановить все полученные tracks
        UI->>S: disconnect
        UI-->>U: Комната заполнена / Повторить
    else Вход успешен
        R-->>S: participant + existing + history
        S-->>UI: success ack
        S-->>Existing: participant-joined
        UI-->>U: Активная комната + media warnings
    end
```

Audio и video запрашиваются отдельными `getUserMedia` вызовами. Отказ одного или обоих создаёт warning, но не блокирует join. Треки, уже полученные до любого failed join, обязательно останавливаются.

### 7.2. Установка mesh connection

```mermaid
sequenceDiagram
    participant N as New participant
    participant S as Socket.io
    participant E as Existing participant

    N->>N: create/get peer(E), add tracks/transceivers
    N->>N: createOffer + setLocalDescription
    N->>S: webrtc:offer target=E
    S->>S: validate same room
    S->>E: offer source=N
    E->>E: create/get peer(N)
    E->>E: setRemoteDescription + flush pending ICE
    E->>E: createAnswer + setLocalDescription
    E->>S: webrtc:answer target=N
    S->>N: answer source=E
    N->>N: setRemoteDescription + flush pending ICE
    N<<->>E: ICE + P2P media
```

Только newcomer создаёт initial offers, поэтому glare не возникает. Дубликат peer connection для одного participant ID запрещён `Map`-lookup.

### 7.3. Camera off/on

Camera off:

1. Защититься от повторного вызова и временно отключить intentional `onended` handler.
2. Вызвать `videoTrack.stop()` и удалить track из local stream.
3. Для каждого video sender выполнить `replaceTrack(null)`; ошибка одной связи не останавливает остальные.
4. Один раз обновить local state и отправить `participant:media-update` с `videoEnabled: false`.
5. UI показывает placeholder локально; остальные получают canonical update от сервера.

Camera on:

1. Выполнить новый `getUserMedia({ video: true })`.
2. Подключить `onended`, добавить новый track в local stream.
3. Для каждого существующего video sender выполнить `replaceTrack(newTrack)`; новый sender не создаётся.
4. Обновить local state и broadcast `videoEnabled: true`.
5. При отказе оставить camera off и показать warning.

Mic toggle меняет `audioTrack.enabled`, затем отправляет фактическое `audioEnabled`. Если audio track отсутствует, включение отдельно запрашивает новый audio track и заменяет/добавляет его аналогично video lifecycle; это позволяет восстановиться после изменения разрешений без встроенного device picker.

`track.onended` использует общий идемпотентный media-ended path: удаляет track, выполняет `replaceTrack(null)`, один раз обновляет состояние и показывает подсказку о восстановлении через настройки браузера/ОС.

### 7.4. Leave и cleanup

```mermaid
flowchart TD
    A[explicit leave / unmount / failed join / disconnect] --> G{cleanup already started?}
    G -->|yes| Z[No-op]
    G -->|no| B[Mark disposed]
    B --> C[Best-effort room:leave when connected]
    C --> D[Remove all socket listeners]
    D --> E[Close peers and clear peer/stream/ICE/sender maps]
    E --> F[Stop all local tracks]
    F --> H[Disconnect socket]
    H --> I[Set final UI only if mounted]
```

`beforeunload` может выполнить best-effort disconnect, но корректность сервера опирается на Socket.io `disconnect`. Серверный общий remove path сначала проверяет membership; после первой успешной операции membership удаляется, поэтому близкие `room:leave` и `disconnect` не создают второе событие или system message.

### 7.5. Autoplay

Каждая remote video tile вызывает `video.play()` после привязки stream. Rejected promise переводит room state в `autoplayBlocked`. Кнопка «Включить звук» является пользовательским жестом, повторяет `play()` для всех remote media elements и исчезает только после успешного воспроизведения.

## 8. Error Handling & Edge Cases

| Ситуация                     | Поведение                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Joining                      | Блокируются повторные submit/toggle; показывается «Подключаемся…».                                     |
| Invalid name/room/message    | Client отклоняет до отправки; server повторно валидирует и возвращает безопасное русское сообщение.    |
| No/denied audio or video     | Вход продолжается, status соответствует полученным tracks, показано предупреждение.                    |
| Both devices unavailable     | Вход продолжается с placeholder и muted indicator.                                                     |
| Room full                    | Join reject, полученные tracks остановлены, socket отключён, кнопка «Повторить вход».                  |
| Initial server unavailable   | `connect_error`, cleanup, явное сообщение «Сервер недоступен» и ручной retry.                          |
| Active socket disconnect     | Утраченное соединение, media/peer cleanup, без auto-reconnect; возврат только через новую форму входа. |
| Unsupported WebRTC           | До запроса устройств показывается «WebRTC не поддерживается»; socket join не выполняется.              |
| ICE/STUN/peer failure        | Ошибка конкретной пары отражается на соответствующей плитке, другие peers/chat продолжают работать.    |
| Early ICE                    | Candidate ставится в per-participant queue до remote description.                                      |
| Bad ICE candidate            | Ошибка фиксируется, candidate пропускается, room session остаётся активной.                            |
| Target left during signaling | Ack `TARGET_NOT_FOUND`; локальный peer закрывается при participant-left.                               |
| Cross-room signaling         | Ack `CROSS_ROOM_SIGNALING`, relay отсутствует.                                                         |
| Autoplay rejected            | Кнопка «Включить звук», повторный `play()` по жесту.                                                   |
| Explicit leaving/left        | Controls отключены; показываются отдельные состояния «Выходим…» и «Вы вышли из комнаты».               |
| Clipboard unavailable        | Fallback-сообщение с просьбой скопировать видимый URL вручную.                                         |
| Internal server error        | Без stack trace; generic русское сообщение, подробность только в server log.                           |

React state изменяется только при `mountedRef.current && !disposed`. Все async media/WebRTC paths проверяют текущую generation/session identity, чтобы поздний promise предыдущей попытки не менял новую сессию.

## 9. Performance & Scalability

- Максимум четыре участника: шесть P2P-пар на комнату и до трёх peer connections/исходящих media copies на клиент.
- Room lookup, participant lookup и cleanup используют `Map`: ожидаемое O(1).
- Join size check и insertion — O(1) и выполняются синхронно.
- Broadcast — O(n), где `n <= 4`.
- Объединение истории при join — O(m log m) из-за сортировки; sequence позволяет заменить сортировку на O(m), но для ожидаемого объёма простота важнее. Реализация предпочтительно объединяет массивы и сортирует по sequence один раз на join.
- История живёт только пока активна комната. Лимит длины одного сообщения — 1000 символов; flood-control не добавляется, чтобы не вводить поведение вне PRD.
- Цель PRD `<=500 ms` в LAN зависит от браузера и сети и проверяется только вручную; приложение не добавляет искусственной буферизации или нормирования битрейта.
- Один процесс означает отсутствие горизонтального масштабирования: без sticky sessions/shared state несколько instances использовать нельзя. Это осознанное ограничение MVP.

## 10. Security & Compliance

- Client и server одинаково валидируют/trim room ID, имя и сообщение.
- Имя — Unicode whitelist и лимит 30; сообщение — plain text и лимит 1000.
- React escaping; запрет `dangerouslySetInnerHTML` и HTML interpolation.
- Sender identity, room membership, sender name и timestamp всегда определяет server.
- Signaling target проверяется на принадлежность той же комнате.
- Размер SDP/ICE payload ограничен, типы полей проверяются.
- Авторизация намеренно отсутствует: знание room ID даёт доступ; это документируется как продуктовый компромисс.
- В браузерном storage и БД ничего не сохраняется.
- Медиа защищено штатным WebRTC DTLS-SRTP; дополнительное E2E не добавляется.
- HTTPS обязателен вне localhost. Сертификаты и reverse proxy находятся вне этого репозитория.
- Логи не содержат SDP, ICE payload, текст чата и stack traces в клиентских ответах.
- Секреты не требуются; `.env.example` содержит только публичную конфигурацию порта/origin.

## 11. Testing Strategy

### 11.1. Unit tests server

- создание комнаты первым join;
- добавление/удаление participant;
- лимит четырёх и отклонение пятого;
- синхронная гонка за последний слот;
- удаление пустой комнаты и её истории;
- user/system message history и chronological merge;
- идемпотентный повторный remove;
- validators для всех incoming payload types.

### 11.2. Socket.io integration tests

Тестовый HTTP/Socket.io server слушает случайный локальный порт; настоящие `socket.io-client` экземпляры подключаются с `reconnection: false`.

- успешный join;
- participant list и существующая history в join ack;
- fifth participant получает `ROOM_FULL`;
- две параллельные попытки на последний slot пропускают ровно одну;
- chat message доставляется всей комнате с server timestamp/name;
- disconnect освобождает slot и создаёт ровно одно leave message;
- explicit leave + disconnect не дублируют событие;
- cross-room signaling отклоняется;
- server подставляет source ID и не доверяет client identity;
- media state обновляется у остальных.

### 11.3. Frontend tests

Vitest + React Testing Library в jsdom:

- name validation: trim, empty, >30, спецсимволы, кириллица, дубликаты не блокируются;
- empty/whitespace и oversized chat message rejection;
- local `HH:MM` formatting from epoch;
- rendering unsupported/server/full/lost/autoplay/leaving/left states;
- video placeholder, participant name и muted state;
- copy-link confirmation/error;
- chat auto-scroll;
- session cleanup helpers и ICE queue тестируются с Web API mocks.

### 11.4. Ручные browser checks

Автоматические тесты не подтверждают фактическую работу camera/mic, P2P и browser permission UI. README содержит checklist для 1–4 вкладок/браузеров, camera lamp, mic, denied/missing devices, autoplay, disconnect, reload, direct production URL, room full, Chrome/Firefox/Edge и LAN latency. Результаты не помечаются пройденными без реального выполнения.

## 12. Deployment & Migration Plan

### 12.1. Development

1. `npm install` из корня создаёт один lockfile.
2. `npm run dev` параллельно запускает server и Vite.
3. Vite proxy передаёт `/socket.io` и `/health` на Node server.

### 12.2. Production

1. `npm run build` создаёт `client/dist`.
2. `npm start` запускает Node server.
3. Express раздаёт assets и возвращает `index.html` для неизвестных GET paths, включая `/room/:roomId`.
4. Deployment предоставляет HTTPS/WSS; один Node instance хранит rooms in-memory.

Переноса данных нет. Restart процесса завершает все комнаты и удаляет историю по определению продукта. Feature flags не нужны. Rollback выполняется развёртыванием предыдущей сборки; активные in-memory rooms при restart теряются.

## 13. Risks & Mitigations

| Риск                                                            | Митигация                                                                                                                                          |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Строгий NAT без TURN не соединяет отдельную пару                | Явно документировать ограничение; не рушить другие peers/chat; TURN запрещён scope.                                                                |
| Offer collision                                                 | Только newcomer создаёт initial offers; peer uniqueness через `Map`.                                                                               |
| ICE до SDP                                                      | Per-peer pending queue и flush после remote description.                                                                                           |
| Camera `stop()` вызывает `onended`                              | Intentional-stop guard и единый идемпотентный update path.                                                                                         |
| `room:leave` почти одновременно с disconnect                    | Единый server remove path с membership guard.                                                                                                      |
| Поздние async callbacks после unmount/retry                     | disposed/mounted refs и session generation token.                                                                                                  |
| Browser autoplay                                                | Перехват rejected `play()` и явная кнопка пользовательского жеста.                                                                                 |
| Permission одного устройства отклонён                           | Независимые media requests; join по фактическим tracks.                                                                                            |
| In-memory single process                                        | Задокументировать отсутствие горизонтального масштабирования и потерю комнат при restart.                                                          |
| История растёт в долгой комнате                                 | 1000 символов на сообщение; room lifetime cleanup. Дополнительное усечение противоречило бы полной истории текущей сессии.                         |
| Целевые browser/media свойства нельзя надёжно проверить в jsdom | Ручной multi-browser WebRTC checklist без ложных заявлений об автоматической проверке.                                                             |
| Node.js скрыт ограниченным PATH песочницы                       | Node.js 20.19.4 и npm 10.8.2 подтверждены вне песочницы; обязательные команды запускать в разрешённом окружении и фиксировать реальные результаты. |

## 14. Open Questions / TBD

Критических открытых вопросов нет. Неопределённые PRD детали (room ID, whitelist имени, длина сообщения, форматы timestamp/error) разрешены в разделе 1.3 минимально и без добавления продуктовых функций.

Перед завершением реализации остаются обязательные операционные подтверждения:

- фактический запуск `npm run lint`, `npm test`, `npm run build`;
- HTTP-проверка production SPA fallback для прямого URL комнаты;
- ручная проверка настоящего WebRTC/media в поддерживаемых браузерах;
- Git-аудит секретов возможен только если рабочая папка будет инициализирована как Git repository.

