import { describe, expect, it, vi } from 'vitest';
import {
  SocketErrorCodes,
  SocketEvents,
} from '../src/constants/socketEvents.js';
import { createRoomService } from '../src/services/roomService.js';
import { registerRoomHandlers } from '../src/socket/registerRoomHandlers.js';

const PARTICIPANT_ID = 'source-participant';
const ROOM_ID = 'room-1';

const silentLogger = {
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
};

/** Creates a manually controlled promise for deterministic lifecycle tests */
const createDeferred = () => {
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  return {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
  };
};

/** Creates a canonical valid join payload */
const createJoinPayload = ({ roomId = ROOM_ID } = {}) => ({
  roomId,
  displayName: 'Алекс',
  audioEnabled: true,
  videoEnabled: true,
});

/** Creates a fake Socket.io socket with observable handlers and emissions */
const createFakeSocket = ({ join = vi.fn().mockResolvedValue() } = {}) => {
  const listeners = new Map();
  const emissions = [];
  const socket = {
    id: PARTICIPANT_ID,
    data: {},
    connected: true,
    on: vi.fn((eventName, listener) => {
      listeners.set(eventName, listener);
    }),
    join,
    leave: vi.fn().mockResolvedValue(),
    to: vi.fn((target) => ({
      emit: (eventName, payload) => {
        emissions.push({ target, eventName, payload });
      },
    })),
    disconnect: vi.fn(),
  };

  return { socket, listeners, emissions };
};

/** Creates a fake Socket.io server with observable direct and room emissions */
const createFakeSocketServer = () => {
  const emissions = [];
  const socketServer = {
    to: vi.fn((target) => ({
      emit: (eventName, payload) => {
        emissions.push({ target, eventName, payload });
      },
    })),
  };

  return { socketServer, emissions };
};

/** Registers handlers around real room state and fake Socket.io transport */
const createHandlerHarness = ({ join } = {}) => {
  const roomService = createRoomService();
  const socketResult = createFakeSocket({ join });
  const socketServerResult = createFakeSocketServer();
  registerRoomHandlers({
    socketServer: socketServerResult.socketServer,
    socket: socketResult.socket,
    roomService,
    logger: silentLogger,
  });

  return {
    roomService,
    ...socketResult,
    socketServer: socketServerResult.socketServer,
    serverEmissions: socketServerResult.emissions,
  };
};

/** Invokes a registered client event and resolves its acknowledgement */
const triggerSocketEvent = ({ listeners, eventName, payload }) =>
  new Promise((resolve) => {
    listeners.get(eventName)(payload, resolve);
  });

/** Waits for a scheduled immediate lifecycle action */
const waitForImmediate = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('room handler lifecycle', () => {
  it('returns current participant media after an asynchronous socket join', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, roomService } = createHandlerHarness({ join });
    roomService.joinRoom({
      roomId: ROOM_ID,
      participantId: 'existing-participant',
      displayName: 'Мария',
      audioEnabled: true,
      videoEnabled: true,
    });
    const joinAcknowledgementPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;

    roomService.updateParticipantMedia({
      participantId: 'existing-participant',
      audioEnabled: true,
      videoEnabled: false,
    });
    joinDeferred.resolve();
    const acknowledgement = await joinAcknowledgementPromise;
    const existingParticipant = acknowledgement.data.existingParticipants.find(
      ({ id }) => id === 'existing-participant',
    );

    expect(existingParticipant.videoEnabled).toBe(false);
  });

  it('disconnects when a missing join snapshot cannot leave the socket room', async () => {
    const { listeners, roomService, socket } = createHandlerHarness();
    vi.spyOn(roomService, 'getJoinSnapshot').mockReturnValue(null);
    socket.leave.mockRejectedValueOnce(new Error('Adapter leave failed'));

    const acknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    const repeatedJoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });

    expect(acknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    expect(repeatedJoinAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    expect(roomService.getRoomSnapshot(ROOM_ID)).toBeNull();

    await waitForImmediate();

    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('rejects chat, media and signaling while socket.join is pending', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, roomService, emissions, serverEmissions } =
      createHandlerHarness({ join });
    const joinAcknowledgementPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;

    const guardedEvents = [
      {
        eventName: SocketEvents.CHAT_SEND,
        payload: { text: 'Сообщение во время входа' },
      },
      {
        eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATE,
        payload: { audioEnabled: false, videoEnabled: false },
      },
      {
        eventName: SocketEvents.WEBRTC_OFFER,
        payload: {
          targetParticipantId: 'target-participant',
          description: { type: 'offer', sdp: 'valid-offer' },
        },
      },
      {
        eventName: SocketEvents.WEBRTC_ANSWER,
        payload: {
          targetParticipantId: 'target-participant',
          description: { type: 'answer', sdp: 'valid-answer' },
        },
      },
      {
        eventName: SocketEvents.WEBRTC_ICE_CANDIDATE,
        payload: {
          targetParticipantId: 'target-participant',
          candidate: { candidate: 'candidate' },
        },
      },
    ];

    for (const { eventName, payload } of guardedEvents) {
      const acknowledgement = await triggerSocketEvent({
        listeners,
        eventName,
        payload,
      });
      expect(acknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    }

    const pendingRoomSnapshot = roomService.getRoomSnapshot(ROOM_ID);
    expect(pendingRoomSnapshot.userMessages).toEqual([]);
    expect(pendingRoomSnapshot.participants[0]).toMatchObject({
      audioEnabled: true,
      videoEnabled: true,
    });
    expect(emissions).toEqual([]);
    expect(serverEmissions).toEqual([]);

    joinDeferred.resolve();
    await expect(joinAcknowledgementPromise).resolves.toMatchObject({
      ok: true,
    });
  });

  it('rolls back a failed socket.join and allows a new join attempt', async () => {
    const join = vi
      .fn()
      .mockRejectedValueOnce(new Error('Adapter join failed'))
      .mockResolvedValueOnce();
    const { listeners, roomService } = createHandlerHarness({ join });

    const failedAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });

    expect(failedAcknowledgement.error.code).toBe(
      SocketErrorCodes.INTERNAL_ERROR,
    );
    expect(roomService.getRoomSnapshot(ROOM_ID)).toBeNull();

    const retryAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    const roomSnapshot = roomService.getRoomSnapshot(ROOM_ID);

    expect(retryAcknowledgement.ok).toBe(true);
    expect(roomSnapshot.participants).toHaveLength(1);
    expect(roomSnapshot.systemMessages).toHaveLength(1);
  });

  it('admits only the first of two concurrent joins from one socket', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, roomService } = createHandlerHarness({ join });
    const firstJoinPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;

    const secondAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload({ roomId: 'another-room' }),
    });

    expect(secondAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    expect(roomService.getRoomCount()).toBe(1);
    expect(roomService.getRoomSnapshot(ROOM_ID).systemMessages).toHaveLength(1);
    expect(join).toHaveBeenCalledOnce();

    joinDeferred.resolve();
    await expect(firstJoinPromise).resolves.toMatchObject({ ok: true });
  });

  it('does not activate a pending join after an explicit leave', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, roomService, socket, emissions, serverEmissions } =
      createHandlerHarness({ join });
    roomService.joinRoom({
      roomId: ROOM_ID,
      participantId: 'observer-participant',
      displayName: 'Наблюдатель',
      audioEnabled: true,
      videoEnabled: true,
    });
    const joinAcknowledgementPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;

    const leaveAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_LEAVE,
      payload: {},
    });
    const earlyRejoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    joinDeferred.resolve();
    const joinAcknowledgement = await joinAcknowledgementPromise;

    expect(leaveAcknowledgement).toEqual({ ok: true });
    expect(earlyRejoinAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    expect(joinAcknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    const roomSnapshot = roomService.getRoomSnapshot(ROOM_ID);
    expect(roomSnapshot.participants.map(({ id }) => id)).toEqual([
      'observer-participant',
    ]);
    expect(roomSnapshot.systemMessages).toHaveLength(1);
    expect(roomSnapshot.systemMessages[0].text).toBe(
      'Наблюдатель присоединился к комнате',
    );
    expect(socket.leave).toHaveBeenCalledTimes(2);
    expect(serverEmissions).toEqual([]);
    expect(
      emissions.some(
        ({ eventName }) => eventName === SocketEvents.ROOM_PARTICIPANT_JOINED,
      ),
    ).toBe(false);

    const rejoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    expect(rejoinAcknowledgement.ok).toBe(true);
  });

  it('rolls back a pending join on disconnect without public room events', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const staleJoinCleanup = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, roomService, socket, emissions, serverEmissions } =
      createHandlerHarness({ join });
    roomService.joinRoom({
      roomId: ROOM_ID,
      participantId: 'observer-participant',
      displayName: 'Наблюдатель',
      audioEnabled: true,
      videoEnabled: true,
    });
    socket.leave.mockImplementation(async () => {
      if (socket.leave.mock.calls.length === 2) {
        staleJoinCleanup.resolve();
      }
    });
    listeners.get(SocketEvents.ROOM_JOIN)(createJoinPayload(), vi.fn());
    await joinStarted.promise;

    socket.connected = false;
    await listeners.get(SocketEvents.DISCONNECT)();
    joinDeferred.resolve();
    await staleJoinCleanup.promise;

    const roomSnapshot = roomService.getRoomSnapshot(ROOM_ID);
    expect(roomSnapshot.participants.map(({ id }) => id)).toEqual([
      'observer-participant',
    ]);
    expect(roomSnapshot.systemMessages).toHaveLength(1);
    expect(serverEmissions).toEqual([]);
    expect(emissions).toEqual([]);
  });

  it('keeps a socket leaving when active room cleanup fails', async () => {
    const { listeners, socket } = createHandlerHarness();
    await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    socket.leave.mockRejectedValueOnce(new Error('Adapter leave failed'));

    const leaveAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_LEAVE,
      payload: {},
    });
    const earlyRejoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });

    expect(leaveAcknowledgement).toEqual({ ok: true });
    expect(earlyRejoinAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    await waitForImmediate();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('forces disconnect when stale pending-join room cleanup fails', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, socket, roomService } = createHandlerHarness({ join });
    socket.leave
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('Stale adapter leave failed'));
    const joinAcknowledgementPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;
    await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_LEAVE,
      payload: {},
    });

    joinDeferred.resolve();
    const joinAcknowledgement = await joinAcknowledgementPromise;
    const earlyRejoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });

    expect(joinAcknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    expect(earlyRejoinAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    expect(roomService.getRoomSnapshot(ROOM_ID)).toBeNull();
    await waitForImmediate();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('keeps a scheduled disconnect after a late pending join settles', async () => {
    const joinDeferred = createDeferred();
    const joinStarted = createDeferred();
    const join = vi.fn(async () => {
      joinStarted.resolve();
      await joinDeferred.promise;
    });
    const { listeners, socket } = createHandlerHarness({ join });
    socket.leave
      .mockRejectedValueOnce(new Error('Initial adapter leave failed'))
      .mockResolvedValueOnce();
    const joinAcknowledgementPromise = triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });
    await joinStarted.promise;
    await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_LEAVE,
      payload: {},
    });

    joinDeferred.resolve();
    const joinAcknowledgement = await joinAcknowledgementPromise;
    const earlyRejoinAcknowledgement = await triggerSocketEvent({
      listeners,
      eventName: SocketEvents.ROOM_JOIN,
      payload: createJoinPayload(),
    });

    expect(joinAcknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    expect(earlyRejoinAcknowledgement.error.code).toBe(
      SocketErrorCodes.ALREADY_JOINED,
    );
    await waitForImmediate();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});
