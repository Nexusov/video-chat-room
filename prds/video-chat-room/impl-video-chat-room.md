# Implementation Plan — Video Chat Room

- [x] 1. Подготовить npm-workspaces и общие инструменты
  - 1.1. Создать root, client и server `package.json` с командами `dev`, `lint`, `test`, `build`, `start`.
  - 1.2. Настроить Vite, Vitest, ESLint, development proxy и jsdom setup.
  - 1.3. Добавить `.gitignore` и `.env.example` без секретов.
  - Проверка: `npm install`, загрузка конфигураций, root `npm run lint`.
  - Зависимости: нет.
  - _Requirements: инфраструктурные требования AGENTS.md; Design: 3.1, 4.1, 12.1_

- [x] 2. Реализовать серверные константы и валидацию контрактов
  - 2.1. Централизовать Socket.io event names и error codes.
  - 2.2. Реализовать validators для room ID, имени, сообщения, media state, SDP и ICE.
  - 2.3. Покрыть validators unit-тестами, включая trim, Unicode-имена, лимиты и malformed payload.
  - Проверка: server unit tests и lint.
  - Зависимости: после 1.
  - _Requirements: F-01, F-04, F-05; PRD functional requirements #5, #6, #8, #24, #38–#40; Design: 1.3, 6.2–6.3, 10_

- [x] 3. Реализовать in-memory Room service
  - 3.1. Добавить синхронные create/join/remove/update operations над `Map`.
  - 3.2. Реализовать атомарный лимит четырёх, уникальный socket participant ID и запрет повторного join.
  - 3.3. Добавить раздельную user/system history с общей sequence и удаление пустой комнаты.
  - 3.4. Покрыть создание, add/remove, limit, race, history и empty deletion unit-тестами.
  - Проверка: server unit tests и lint.
  - Зависимости: после 2.
  - _Requirements: F-05, F-12–F-16, F-18; PRD functional requirements #5, #6, #8, #9, #24, #28–#30, #32, #40; Design: 4.2, 5, 9_

- [x] 4. Реализовать Socket.io join/leave lifecycle
  - 4.1. Создать тестируемый Express/HTTP/Socket.io server factory.
  - 4.2. Реализовать validated `room:join`, participant-joined и canonical join history.
  - 4.3. Реализовать единый идемпотентный explicit leave/disconnect path без дубликатов.
  - 4.4. Покрыть successful join, list/history, fifth participant, final-slot race, disconnect slot и duplicate leave integration-тестами.
  - Проверка: Socket.io integration tests и lint.
  - Зависимости: после 3.
  - _Requirements: F-04, F-05, F-15–F-18; PRD functional requirements #5, #6, #8, #9, #28–#30, #32, #35; Design: 6.3, 7.1, 7.4, 8_

- [x] 5. Реализовать серверные chat, media-state и signaling handlers
  - 5.1. Реализовать chat с server timestamp/name, plain-text history и broadcast в комнате.
  - 5.2. Реализовать canonical participant media updates.
  - 5.3. Реализовать offer/answer/ICE relay с source из socket и same-room target validation.
  - 5.4. Покрыть chat delivery, media broadcast, forged sender и cross-room signaling integration-тестами.
  - Проверка: полный server test suite и lint.
  - Зависимости: после 4.
  - _Requirements: F-09, F-12–F-16; PRD functional requirements #16, #24, #38–#40; Design: 6.2–6.3, 7.2, 10_

- [x] 6. Реализовать server entry point и production SPA serving
  - 6.1. Добавить health endpoint, production static assets и fallback на `index.html` для `/room/:roomId`.
  - 6.2. Добавить безопасные ошибки и graceful shutdown.
  - Проверка: server tests, build и HTTP smoke test прямого room URL после появления client build.
  - Зависимости: после 5; HTTP smoke test завершается после 14.
  - _Requirements: F-02, F-04; PRD functional requirement #35; Design: 6.1, 8, 12.2_

- [x] 7. Реализовать клиентские validation/utils и маршрутизацию
  - 7.1. Добавить shared validators, local-time formatter и WebRTC feature detection.
  - 7.2. Реализовать `/` и `/room/:roomId` с in-memory передачей имени без browser storage.
  - 7.3. Реализовать создание UUID комнаты, прямую ссылку с повторным вводом имени и invalid-room state.
  - 7.4. Покрыть name/message validation и time formatting frontend-тестами.
  - Проверка: client tests и lint.
  - Зависимости: после 1–2.
  - _Requirements: F-01–F-04, F-13; PRD functional requirements #5, #6, #24, #28–#30, #36, #38–#40; Design: 1.3, 4.3, 8, 10_

- [x] 8. Реализовать lifecycle локальных media tracks
  - 8.1. Независимо получать audio/video и возвращать фактические состояния с warnings.
  - 8.2. Реализовать mic toggle, camera stop/remove/reacquire и `track.onended` guards.
  - 8.3. Реализовать идемпотентную остановку всех tracks при failed join/unmount/leave.
  - 8.4. Покрыть media lifecycle mock-тестами.
  - Проверка: targeted client tests и lint.
  - Зависимости: после 7.
  - _Requirements: F-06, F-09, F-10; PRD functional requirements #13, #14, #16, #18–#20, #33, #34; Design: 4.3–4.4, 7.1, 7.3, 8_

- [x] 9. Реализовать WebRTC peer manager
  - 9.1. Хранить peer, stream, sender и pending-candidate maps по remote participant ID.
  - 9.2. Создавать стабильные audio/video transceiver и предотвращать duplicate peers/senders.
  - 9.3. Реализовать newcomer-only offers, answers, ontrack и ICE queue/flush.
  - 9.4. Реализовать per-peer failure isolation и idempotent close/clear.
  - 9.5. Покрыть peer uniqueness и ранние/ошибочные ICE mock-тестами.
  - Проверка: targeted client tests и lint.
  - Зависимости: после 8.
  - _Requirements: F-06, F-07, F-18; PRD functional requirements #14, #18–#20, #34; Design: 3.2–3.3, 4.4, 7.2, 13_

- [x] 10. Реализовать room-session orchestration
  - 10.1. Создать Socket.io client с `reconnection: false` и контролируемым listener lifecycle.
  - 10.2. Связать media acquisition, join ack, peer offers и canonical room state.
  - 10.3. Связать chat/media/signaling events с peer manager и UI model.
  - 10.4. Реализовать generation/disposed guards, failed join cleanup, lost connection и manual retry.
  - 10.5. Покрыть cleanup/state transitions тестами.
  - Проверка: client tests и lint.
  - Зависимости: после 5, 8 и 9.
  - _Requirements: F-04–F-10, F-12–F-18; PRD functional requirements #5, #6, #8, #9, #13, #14, #16, #18–#20, #24, #28–#30, #32–#37; Design: 4.3–4.4, 7, 8_

- [x] 11. Реализовать видеосетку и представление media state
  - 11.1. Создать rubber desktop grid для 1–4 плиток с отдельным self-view.
  - 11.2. Добавить video binding, name overlay, silhouette placeholder и muted indicator.
  - 11.3. Отображать состояние ошибки отдельной peer-пары без остановки комнаты.
  - 11.4. Покрыть placeholder/name/muted/media-state rendering frontend-тестами.
  - Проверка: client tests, lint и build.
  - Зависимости: после 10.
  - _Requirements: F-06–F-10, F-16, F-18; PRD functional requirements #13, #14, #16, #18–#20, #33, #34; Design: 4.3, 8, 11.3_

- [x] 12. Реализовать chat и participant panels
  - 12.1. Отобразить chronological user/system history, sender и локальное `HH:MM`.
  - 12.2. Реализовать controlled message form с запретом пустых сообщений и auto-scroll.
  - 12.3. Реализовать актуальный participant list и media statuses.
  - 12.4. Покрыть XSS plain-text rendering и auto-scroll frontend-тестами.
  - Проверка: client tests, lint и build.
  - Зависимости: после 10.
  - _Requirements: F-12–F-18; PRD functional requirements #24, #38–#40; Design: 4.3, 5.3–5.4, 10, 11.3_

- [x] 13. Реализовать controls и все явные UI states
  - 13.1. Связать mic, camera, leave и manual retry controls с room session.
  - 13.2. Реализовать copy-link с подтверждением и fallback.
  - 13.3. Реализовать joining, active, full, device warning, unsupported, server unavailable, lost, autoplay, leaving и left states.
  - 13.4. Обработать rejected `play()` и кнопку «Включить звук».
  - 13.5. Покрыть error/autoplay/copy/leave state rendering frontend-тестами.
  - Проверка: полный client test suite, lint и build.
  - Зависимости: после 10–12.
  - _Requirements: F-02, F-03, F-09, F-10, F-17, F-18; PRD functional requirements #8, #13, #14, #16, #18–#20, #28, #33–#37; Design: 4.3, 7.5, 8, 11.3_

- [x] 14. Завершить responsive SCSS и production integration
  - 14.1. Добавить глобальные SCSS tokens/mixins и desktop-first layout от 1024 px.
  - 14.2. Проверить сетку, panels и controls при 1–4 participants и длинном допустимом тексте.
  - 14.3. Собрать client, запустить production server и выполнить HTTP smoke test `/` и прямого `/room/:roomId`.
  - Проверка: lint, tests, build, production HTTP smoke.
  - Зависимости: после 6 и 11–13.
  - _Requirements: F-02, F-04, F-05, F-07, F-08 и все UI Must PRD; Design: 3.1, 6.1, 12.2_

- [x] 15. Подготовить README и ручной WebRTC checklist
  - 15.1. Описать назначение, возможности, структуру, mesh/Socket.io responsibilities и ограничения.
  - 15.2. Описать prerequisites, env, install/dev/build/start/lint/test и HTTPS.
  - 15.3. Добавить ручной checklist, known limitations без TURN, PRD→TDD→plan→implementation и demo 1–3 минуты.
  - Проверка: команды и пути README сопоставлены с реальными package scripts.
  - Зависимости: после 14.
  - _Requirements: все требования документации AGENTS.md; Design: 11.4, 12, 13_

- [x] 16. Выполнить финальный Must-аудит и release checks
  - 16.1. Сопоставить все 36 Must с кодом или тестом и исправить пробелы.
  - 16.2. Запустить `npm run lint`, `npm test`, `npm run build` из корня.
  - 16.3. Повторить production direct-room HTTP smoke и проверить отсутствие секретов/временных файлов.
  - 16.4. Отметить только подтверждённые задачи и честно зафиксировать ручные проверки/ограничения.
  - Проверка: полный green pipeline и audit matrix.
  - Зависимости: после 15.
  - _Requirements: F-01–F-10, F-12–F-18; PRD functional requirements #1–#40 и Final review AGENTS.md; Design: 10–14_

## Итоговая верификация

- Все 36 Must-требований сопоставлены с реализацией, автоматическим тестом либо пунктом ручного WebRTC checklist.
- `npm run lint`, `npm test` (83 теста) и `npm run build` успешно выполнены из корня репозитория.
- Production smoke подтвердил ответы `200` для `/`, `/room/final-smoke-room` и `/health`; прямой URL комнаты возвращает React entry point.
- Реальные audio/video, autoplay policy, межбраузерность и задержка оставлены непомеченными в README до ручной проверки на физических устройствах.
