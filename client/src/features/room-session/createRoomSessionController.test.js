import { describe, expect, it, vi } from 'vitest';

import { SOCKET_EVENTS } from '../../shared/api';
import { ROOM_SESSION_STATUS } from '../../shared/config/constants';
import { createRoomSessionController } from './createRoomSessionController';

/** Creates a Socket.io test double with configurable join acknowledgement. */
const createFakeSocket = ({ joinResponse, deferJoinAcknowledgement = false }) => {
  const listeners = new Map();
  const outgoingEvents = [];
  let pendingJoinAcknowledgement = null;

  /** Dispatches a server-side event to registered client listeners. */
  const dispatch = (event, payload) => {
    [...(listeners.get(event) ?? [])].forEach((listener) => listener(payload));
  };

  const socket = {
    connected: false,
    outgoingEvents,
    on: vi.fn((event, listener) => {
      const eventListeners = listeners.get(event) ?? new Set();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
    }),
    off: vi.fn((event, listener) => {
      listeners.get(event)?.delete(listener);
    }),
    connect: vi.fn(() => {
      socket.connected = true;
      queueMicrotask(() => dispatch('connect'));
    }),
    disconnect: vi.fn(() => {
      const wasConnected = socket.connected;
      socket.connected = false;

      if (wasConnected) {
        dispatch('disconnect');
      }
    }),
    emit: vi.fn((event, payload, acknowledgement) => {
      outgoingEvents.push({ event, payload });

      if (event === SOCKET_EVENTS.ROOM_JOIN) {
        if (deferJoinAcknowledgement) {
          pendingJoinAcknowledgement = acknowledgement;

          return;
        }

        acknowledgement(joinResponse);

        return;
      }

      acknowledgement?.({ ok: true, data: {} });
    }),
    serverDisconnect: () => {
      socket.connected = false;
      dispatch('disconnect');
    },
    respondToJoin: () => {
      pendingJoinAcknowledgement?.(joinResponse);
      pendingJoinAcknowledgement = null;
    },
  };

  return socket;
};

/** Creates a local-media service test double with controllable state changes. */
const createFakeMediaFactory = (services) => (callbacks) => {
  let state = { audioEnabled: true, videoEnabled: true };
  let stopped = false;
  const service = {
    initialize: vi.fn(async () => {
      callbacks.onStateChange(state);

      return { stream: {}, state, warnings: [] };
    }),
    getState: () => state,
    getStream: () => ({ id: 'local-stream' }),
    getTrack: (kind) => state[`${kind}Enabled`] ? { kind } : null,
    getWarnings: () => [],
    stop: vi.fn(() => {
      stopped = true;
    }),
    toggleAudio: vi.fn(async () => {
      state = { ...state, audioEnabled: !state.audioEnabled };
      callbacks.onStateChange(state);

      return state.audioEnabled ? { kind: 'audio' } : { kind: 'audio', enabled: false };
    }),
    toggleVideo: vi.fn(async () => {
      state = { ...state, videoEnabled: !state.videoEnabled };
      callbacks.onStateChange(state);

      return state.videoEnabled ? { kind: 'video' } : null;
    }),
    endTrack: vi.fn(async (kind) => {
      state = { ...state, [`${kind}Enabled`]: false };
      const track = { kind };
      callbacks.onStateChange(state);
      await callbacks.onTrackEnded({ kind, track });
    }),
    wasStopped: () => stopped,
  };
  services.push(service);

  return service;
};

/** Creates a peer-manager test double and exposes its attempt-scoped signaling callback. */
const createFakePeerFactory = (services) => (options) => {
  const service = {
    options,
    close: vi.fn(),
    createOffer: vi.fn(async (participantId) => options.sendSignal({
      event: SOCKET_EVENTS.WEBRTC_OFFER,
      payload: {
        targetParticipantId: participantId,
        description: { type: 'offer', sdp: 'offer' },
      },
    })),
    getRemoteStream: vi.fn(() => null),
    handleAnswer: vi.fn(async () => {}),
    handleIceCandidate: vi.fn(async () => {}),
    handleOffer: vi.fn(async () => {}),
    removePeer: vi.fn(),
    replaceTrack: vi.fn(async () => {}),
  };
  services.push(service);

  return service;
};

const SUCCESSFUL_JOIN_RESPONSE = {
  ok: true,
  data: {
    selfParticipantId: 'self',
    existingParticipants: [{
      id: 'remote',
      displayName: 'Борис',
      audioEnabled: true,
      videoEnabled: true,
    }],
    participants: [
      {
        id: 'self',
        displayName: 'Анна',
        audioEnabled: true,
        videoEnabled: true,
      },
      {
        id: 'remote',
        displayName: 'Борис',
        audioEnabled: true,
        videoEnabled: true,
      },
    ],
    messages: [],
  },
};

describe('createRoomSessionController', () => {
  it('stops acquired resources when the room-full acknowledgement rejects joining', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({
      joinResponse: {
        ok: false,
        error: { code: 'ROOM_FULL', message: 'Комната заполнена' },
      },
    });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });

    const joinResult = await controller.join();

    expect(joinResult).toMatchObject({ ok: false, error: { code: 'ROOM_FULL' } });
    expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.ROOM_FULL);
    expect(mediaServices[0].stop).toHaveBeenCalledTimes(1);
    expect(peerServices[0].close).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('updates the self participant after a local camera toggle', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();

    await controller.toggleCamera();

    const selfParticipant = controller.getSnapshot().participants.find(({ id }) => id === 'self');
    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(false);
    expect(selfParticipant.videoEnabled).toBe(false);
    expect(peerServices[0].replaceTrack).toHaveBeenCalledWith({ kind: 'video', track: null });
    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: false },
    });
  });

  it('prevents a stale peer task from signaling through a retried socket', async () => {
    const mediaServices = [];
    const peerServices = [];
    const sockets = [
      createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE }),
      createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE }),
    ];
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => sockets.shift(),
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    const staleSendSignal = peerServices[0].options.sendSignal;
    await controller.leave();
    await controller.retry();
    const activeSocket = peerServices[1].options.sendSignal;

    await expect(staleSendSignal({
      event: SOCKET_EVENTS.WEBRTC_OFFER,
      payload: { targetParticipantId: 'remote' },
    })).rejects.toThrow('Socket connection is unavailable');
    await expect(activeSocket({
      event: SOCKET_EVENTS.WEBRTC_OFFER,
      payload: { targetParticipantId: 'remote' },
    })).resolves.toMatchObject({ ok: true });
  });

  it('stops all resources and exposes connection loss after an unexpected disconnect', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();

    socket.serverDisconnect();
    await vi.waitFor(() => {
      expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.CONNECTION_LOST);
    });

    expect(mediaServices[0].stop).toHaveBeenCalledTimes(1);
    expect(peerServices[0].close).toHaveBeenCalledTimes(1);
  });

  it('does not become active after disconnecting while join acknowledgement is pending', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({
      joinResponse: SUCCESSFUL_JOIN_RESPONSE,
      deferJoinAcknowledgement: true,
    });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    const joinPromise = controller.join();
    await vi.waitFor(() => {
      expect(socket.outgoingEvents).toContainEqual(expect.objectContaining({
        event: SOCKET_EVENTS.ROOM_JOIN,
      }));
    });

    socket.serverDisconnect();
    socket.respondToJoin();
    await joinPromise;
    await vi.waitFor(() => {
      expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.SERVER_UNAVAILABLE);
    });

    expect(controller.getSnapshot().status).not.toBe(ROOM_SESSION_STATUS.ACTIVE);
    expect(mediaServices[0].stop).toHaveBeenCalledTimes(1);
    expect(peerServices[0].close).toHaveBeenCalledTimes(1);
  });

  it('reconciles a device-ended track with stable senders and the server', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();

    await mediaServices[0].endTrack('video');

    expect(peerServices[0].replaceTrack).toHaveBeenCalledWith({
      kind: 'video',
      track: null,
    });
    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: false },
    });
  });

  it('disconnects immediately and stops resources during destroy cleanup', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Анна',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();

    controller.destroy();

    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.ROOM_LEAVE,
      payload: {},
    });
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(mediaServices[0].stop).toHaveBeenCalledTimes(1);
    expect(peerServices[0].close).toHaveBeenCalledTimes(1);
  });
});
