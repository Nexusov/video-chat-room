import { describe, expect, it, vi } from 'vitest';

import { SOCKET_EVENTS } from '../../shared/api';
import { ROOM_SESSION_STATUS } from '../../shared/config/constants';
import { createRoomSessionController } from './createRoomSessionController';
import { createFakeMediaFactory } from './test-utils/createFakeMediaFactory';
import { createFakePeerFactory } from './test-utils/createFakePeerFactory';
import { createFakeSocket } from './test-utils/createFakeSocket';
import { SUCCESSFUL_JOIN_RESPONSE } from './test-utils/roomSessionFixtures';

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

    expect(joinResult).toMatchObject({
      ok: false,
      error: { code: 'ROOM_FULL' },
    });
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

    const selfParticipant = controller
      .getSnapshot()
      .participants.find(({ id }) => id === 'self');
    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(false);
    expect(selfParticipant.videoEnabled).toBe(false);
    expect(peerServices[0].replaceTrack).toHaveBeenCalledWith({
      kind: 'video',
      track: null,
    });
    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: false },
    });

    await controller.toggleCamera();

    const enabledSelfParticipant = controller
      .getSnapshot()
      .participants.find(({ id }) => id === 'self');
    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(true);
    expect(enabledSelfParticipant.videoEnabled).toBe(true);
    expect(peerServices[0].replaceTrack).toHaveBeenLastCalledWith({
      kind: 'video',
      track: { kind: 'video' },
    });
    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: true },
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

    await expect(
      staleSendSignal({
        event: SOCKET_EVENTS.WEBRTC_OFFER,
        payload: { targetParticipantId: 'remote' },
      }),
    ).rejects.toThrow('Socket connection is unavailable');
    await expect(
      activeSocket({
        event: SOCKET_EVENTS.WEBRTC_OFFER,
        payload: { targetParticipantId: 'remote' },
      }),
    ).resolves.toMatchObject({ ok: true });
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
      expect(controller.getSnapshot().status).toBe(
        ROOM_SESSION_STATUS.CONNECTION_LOST,
      );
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
      expect(socket.outgoingEvents).toContainEqual(
        expect.objectContaining({
          event: SOCKET_EVENTS.ROOM_JOIN,
        }),
      );
    });

    socket.serverDisconnect();
    socket.respondToJoin();
    await joinPromise;
    await vi.waitFor(() => {
      expect(controller.getSnapshot().status).toBe(
        ROOM_SESSION_STATUS.SERVER_UNAVAILABLE,
      );
    });

    expect(controller.getSnapshot().status).not.toBe(
      ROOM_SESSION_STATUS.ACTIVE,
    );
    expect(mediaServices[0].stop).toHaveBeenCalledTimes(1);
    expect(peerServices[0].close).toHaveBeenCalledTimes(1);
  });

  it('keeps a media update received before the join acknowledgement', async () => {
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
      expect(socket.outgoingEvents).toContainEqual(
        expect.objectContaining({ event: SOCKET_EVENTS.ROOM_JOIN }),
      );
    });

    socket.serverEmit({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATED,
      payload: {
        participantId: 'remote',
        audioEnabled: true,
        videoEnabled: false,
      },
    });
    socket.respondToJoin();
    await joinPromise;

    const remoteParticipant = controller
      .getSnapshot()
      .participants.find(({ id }) => id === 'remote');
    expect(remoteParticipant.videoEnabled).toBe(false);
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
