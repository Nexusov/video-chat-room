# AGENTS.md

## Project sources

Before planning or implementation, read:

- `prds/video-chat-room/prd-video-chat-room.md` — product requirements and the source of truth;
- `prds/video-chat-room/rules/prd-design.mdc` — rules for creating the technical design document;
- `prds/video-chat-room/rules/prd-tasks.mdc` — rules for creating the implementation plan.

Generated documents must be written to:

- `prds/video-chat-room/design-video-chat-room.md`;
- `prds/video-chat-room/impl-video-chat-room.md`.

Do not modify the source PRD or MDC rule files.

If requirements conflict, use this priority:

1. `prd-video-chat-room.md`;
2. this `AGENTS.md`;
3. `design-video-chat-room.md`;
4. `impl-video-chat-room.md`;
5. implementation assumptions.

## Workflow

Follow this sequence:

1. Read the PRD, MDC rules, this file, and the current repository.
2. Create `design-video-chat-room.md` according to `prd-design.mdc`.
3. Review the design against the PRD and this file.
4. Create `impl-video-chat-room.md` according to `prd-tasks.mdc`.
5. Implement tasks in dependency order.
6. After every task, run the relevant checks.
7. Mark a task complete only after implementation and verification.
8. Before finishing, audit every PRD `Must` requirement.

Do not stop after creating documentation. Continue until the requested implementation is complete.

Ask a question only when a critical blocker cannot be resolved from the repository documents. Resolve non-critical decisions independently and document them in the TDD or README.

## Repository architecture

Use one npm-workspaces monorepository:

```text
.
├── client/
├── server/
├── prds/
├── AGENTS.md
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

Required stack:

- JavaScript ES6+, not TypeScript;
- React + Vite;
- Node.js + Express;
- Socket.io;
- native browser WebRTC;
- in-memory server state;
- no database.

Do not use:

- LiveKit;
- PeerJS;
- Agora;
- Twilio;
- Daily;
- SFU services;
- TURN servers;
- Redis;
- JWT;
- authentication;
- `localStorage` or `sessionStorage`;
- features excluded by the PRD.

The following commands must work from the repository root:

```bash
npm install
npm run dev
npm run lint
npm test
npm run build
```

Use npm workspaces and one root command to run the client and server in development.

For production, prefer one origin: Node.js serves the built React application and Socket.io. Direct room URLs and page reloads must work.

## Frontend architecture

Use a lightweight feature-oriented structure, not strict or over-engineered FSD:

```text
client/src/
├── app/
├── pages/
├── widgets/
├── features/
├── shared/
└── main.jsx
```

Recommended responsibilities:

- `app` — application bootstrap and routing;
- `pages` — home page and room page;
- `widgets` — video grid, chat panel, participant panel, room controls;
- `features/room-session` — Socket.io and WebRTC orchestration;
- `features/local-media` — camera and microphone lifecycle;
- `shared/api` — Socket.io client;
- `shared/lib` — low-level WebRTC helpers;
- `shared/ui`, `shared/config`, `shared/utils` — reusable code.

Do not:

- put all room logic in one React component;
- split tightly coupled WebRTC logic into many tiny modules;
- store `MediaStream`, `RTCPeerConnection`, or socket instances in serializable state;
- create duplicate Socket.io listeners during rerenders.

Use refs or lifecycle-managed services for mutable WebRTC and Socket.io objects.

## Backend architecture

Prefer:

```text
server/src/
├── socket/
├── services/
├── validation/
├── constants/
├── config/
└── index.js
```

Store rooms in a `Map` inside one Node.js process.

A room contains:

- participants;
- user-message history;
- system-message history.

A participant contains:

- internal unique ID;
- display name;
- microphone state;
- camera state.

Delete the room and its history after the final participant leaves.

## Socket.io rules

Centralize event names and document all payloads and acknowledgements in the TDD.

The server must:

- validate every incoming payload;
- enforce the four-participant limit;
- verify that signaling sender and target belong to the same room;
- reject signaling across rooms;
- remove participants on disconnect;
- avoid duplicate leave events;
- delete empty rooms.

The room-size check and participant insertion must be one synchronous operation with no `await` between them.

Disable automatic client reconnection:

```js
reconnection: false
```

A disconnected participant returns only through a new manual join.

Any valid room ID from the URL creates a room when it does not already exist. There is no “room not found” state.

## WebRTC rules

Use native WebRTC mesh topology.

Each client stores one peer connection per remote participant:

```js
Map<participantId, RTCPeerConnection>
```

Never use one global peer connection for the entire room.

At four participants:

- the room has six peer-to-peer connection pairs;
- each client has up to three peer connections.

Use modern APIs:

- `RTCPeerConnection`;
- `addTrack` or `addTransceiver`;
- `ontrack`;
- `RTCRtpSender.replaceTrack`.

Do not use deprecated `addStream`.

### Offer ownership

To avoid offer collision:

- a newly joined participant receives the existing participant list;
- only the new participant creates offers to existing participants;
- existing participants create answers;
- never create duplicate peer connections for the same participant.

### ICE candidates

ICE candidates may arrive before `setRemoteDescription`.

Maintain pending candidates per participant. Queue candidates while `remoteDescription` is missing, then add them after `setRemoteDescription` succeeds.

A failed individual ICE candidate must not crash the entire room.

### Media streams

Add all available local tracks to every peer connection.

Associate each remote stream with a participant ID and remove it when that participant leaves.

## Media-device rules

A user must still be able to join when:

- no camera exists;
- no microphone exists;
- access to one device is denied;
- access to both devices is denied.

Do not let one failed `getUserMedia({ audio: true, video: true })` abort the entire join flow. Use independent acquisition or fallback logic and derive media state from tracks actually obtained.

Stop already acquired tracks when joining is rejected, including the room-full case.

Handle `track.onended`.

### Microphone

Muting may use:

```js
audioTrack.enabled = false;
```

Broadcast the new microphone state through Socket.io.

### Camera

Do not implement camera-off only as:

```js
videoTrack.enabled = false;
```

Camera-off must:

1. call `videoTrack.stop()`;
2. remove the track from the local stream;
3. call `replaceTrack(null)` for every matching video sender;
4. broadcast `videoEnabled: false`;
5. show a placeholder.

Camera-on must:

1. request a new video track;
2. add it to the local stream;
3. call `replaceTrack(newTrack)` on existing video senders;
4. avoid duplicate senders;
5. broadcast `videoEnabled: true`.

Prefer a sender/transceiver design that avoids full renegotiation when toggling the camera.

## Cleanup rules

Cleanup must be idempotent and cover:

- explicit leave;
- tab close;
- page reload;
- Socket.io disconnect;
- failed join;
- component unmount.

Client cleanup must:

- close every peer connection;
- clear peer, stream, and ICE-candidate maps;
- stop local media tracks;
- remove Socket.io listeners;
- disconnect the socket;
- avoid state updates after unmount.

Server cleanup must:

- remove the participant;
- free the room slot;
- notify others exactly once;
- add one system leave message;
- delete an empty room.

Do not produce duplicate system messages when `room:leave` and `disconnect` happen close together.

## Chat and participants

The chat must:

- use Socket.io;
- be stored in room memory;
- be returned to newly joined participants;
- show sender name;
- use a server timestamp;
- format time as local client `HH:MM`;
- reject empty and whitespace-only messages;
- have a reasonable maximum message length;
- auto-scroll to the latest message;
- include join and leave system messages.

Participant list and media state must update in real time.

Duplicate display names are allowed. Internal IDs determine identity.

## Validation and security

Validate on both client and server.

Required safeguards:

- trim names and messages;
- display name maximum: 30 characters;
- reasonable message-length limit;
- reject empty messages;
- escape untrusted content;
- never use `dangerouslySetInnerHTML`;
- never trust room, participant, sender, or target IDs from the client;
- never expose stack traces to users.

Do not save the participant name or room state in browser storage.

## UI requirements

The UI is Russian and desktop-first for widths from 1024 px.

Prioritize clarity and working states over visual complexity.

Support explicit states for:

- joining;
- active room;
- room full;
- missing or denied media devices;
- unsupported WebRTC;
- unavailable server;
- lost Socket.io connection;
- blocked autoplay;
- leaving or left room.

Handle rejected `HTMLMediaElement.play()` and provide a user action such as “Включить звук”.

## Testing

At minimum, add:

### Unit tests

- room creation;
- participant add/remove;
- four-participant limit;
- empty-room deletion;
- message history.

### Socket.io integration tests

- successful join;
- participant list and history on join;
- fifth participant rejected;
- race for the final slot;
- chat delivery;
- disconnect frees a slot;
- cross-room signaling rejected.

### Frontend tests

- name validation;
- empty-message rejection;
- local-time formatting;
- error-state rendering;
- media-state rendering.

Real audio/video behavior requires a documented manual browser checklist. Do not claim it was automatically verified unless it actually was.

## Quality rules

Use:

- clear names;
- small focused functions;
- centralized Socket.io event names;
- controlled listener lifecycle;
- comments only for non-obvious logic.

Do not:

- leave production TODO implementations;
- hide errors with empty `catch` blocks;
- remove meaningful tests to make CI green;
- alter the PRD to match incomplete code;
- claim checks passed without running them.

After relevant changes, run the appropriate checks. Before finishing, run:

```bash
npm run lint
npm test
npm run build
```

Report their real results.

## README

Keep README consistent with the actual project. Include:

- project purpose;
- implemented features;
- monorepository structure;
- WebRTC mesh and Socket.io responsibilities;
- prerequisites;
- installation;
- development commands;
- production build and start;
- environment variables;
- lint, test, and build commands;
- HTTPS requirement outside localhost;
- limitation caused by absence of TURN;
- manual browser checklist;
- known limitations;
- short PRD → TDD → plan → implementation explanation;
- 1–3 minute demo scenario.

## Final review

Before declaring completion:

1. Match every PRD `Must` requirement to code or a test.
2. Fix missing or partial requirements.
3. Verify all root commands.
4. Verify direct room URLs in the production build.
5. Check that no secrets or temporary files are committed.
6. Update completed checkboxes in the implementation plan.
7. Report remaining manual checks and known limitations honestly.
