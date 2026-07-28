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

  it('starts offers without waiting for the post-join media acknowledgement', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const emitImplementation = socket.emit.getMockImplementation();
    let mediaAcknowledgement = null;
    socket.emit.mockImplementation((event, payload, acknowledgement) => {
      if (event === SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE) {
        socket.outgoingEvents.push({ event, payload });
        mediaAcknowledgement = acknowledgement;

        return;
      }

      emitImplementation(event, payload, acknowledgement);
    });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    const joinPromise = controller.join();

    await vi.waitFor(() => {
      expect(peerServices[0].createOffer).toHaveBeenCalledWith('remote');
    });
    expect(mediaAcknowledgement).toBeTypeOf('function');

    mediaAcknowledgement({ ok: true, data: {} });
    const joinResult = await joinPromise;

    expect(joinResult).toMatchObject({ ok: true });
    expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.ACTIVE);
    expect(socket.outgoingEvents).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: true },
    });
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

  it('publishes disabled camera state after a partial peer replacement failure', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    const outgoingEventCount = socket.outgoingEvents.length;
    const replacementError = new AggregateError(
      [new Error('Video replacement failed')],
      'Failed to replace video track for some peers',
    );
    peerServices[0].replaceTrack.mockImplementationOnce(async () => {
      peerServices[0].options.onPeerError({
        participantId: 'failed-peer',
        message: 'Peer video replacement failed',
      });

      throw replacementError;
    });

    const toggleResult = await controller.toggleCamera();

    const selfParticipant = controller
      .getSnapshot()
      .participants.find(({ id }) => id === 'self');
    expect(toggleResult).toMatchObject({ ok: true });
    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(false);
    expect(selfParticipant.videoEnabled).toBe(false);
    expect(controller.getSnapshot().peerErrors).toEqual({
      'failed-peer': 'Peer video replacement failed',
    });
    expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.ACTIVE);
    expect(peerServices[0].replaceTrack).toHaveBeenCalledWith({
      kind: 'video',
      track: null,
    });
    expect(socket.outgoingEvents.slice(outgoingEventCount)).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: false },
    });
  });

  it('publishes enabled camera state without rolling back successful peers', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    await controller.toggleCamera();
    const outgoingEventCount = socket.outgoingEvents.length;
    const replacementError = new AggregateError(
      [new Error('Second peer replacement failed')],
      'Failed to replace video track for some peers',
    );
    let successfulPeerTrack = null;
    peerServices[0].replaceTrack.mockImplementationOnce(async ({ track }) => {
      successfulPeerTrack = track;
      peerServices[0].options.onPeerError({
        participantId: 'failed-peer',
        message: 'Peer video replacement failed',
      });

      throw replacementError;
    });

    const toggleResult = await controller.toggleCamera();

    expect(toggleResult).toMatchObject({ ok: true });
    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(true);
    expect(mediaServices[0].getTrack('video')).toEqual({ kind: 'video' });
    expect(successfulPeerTrack).toEqual({ kind: 'video' });
    expect(controller.getSnapshot().peerErrors).toEqual({
      'failed-peer': 'Peer video replacement failed',
    });
    expect(controller.getSnapshot().status).toBe(ROOM_SESSION_STATUS.ACTIVE);
    expect(socket.outgoingEvents.slice(outgoingEventCount)).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: true },
    });
  });

  it('clears only the recovered participant peer error', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    peerServices[0].options.onPeerError({
      participantId: 'remote',
      message: 'Remote peer failed',
    });
    peerServices[0].options.onPeerError({
      participantId: 'other-peer',
      message: 'Other peer failed',
    });

    peerServices[0].options.onPeerRecovered({ participantId: 'remote' });

    expect(controller.getSnapshot().peerErrors).toEqual({
      'other-peer': 'Other peer failed',
    });
  });

  it('removes only the leaving participant peer error', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    peerServices[0].options.onPeerError({
      participantId: 'remote',
      message: 'Remote peer failed',
    });
    peerServices[0].options.onPeerError({
      participantId: 'other-peer',
      message: 'Other peer failed',
    });

    socket.serverEmit({
      event: SOCKET_EVENTS.ROOM_PARTICIPANT_LEFT,
      payload: {
        participantId: 'remote',
        participants: controller
          .getSnapshot()
          .participants.filter(({ id }) => id !== 'remote'),
        systemMessage: {
          id: 'system-leave',
          type: 'system',
          text: 'Remote participant left',
          timestamp: new Date().toISOString(),
        },
      },
    });

    expect(controller.getSnapshot().participants).not.toContainEqual(
      expect.objectContaining({ id: 'remote' }),
    );
    expect(peerServices[0].removePeer).toHaveBeenCalledWith('remote');
    expect(controller.getSnapshot().peerErrors).toEqual({
      'other-peer': 'Other peer failed',
    });
  });

  it('does not publish media state when the local camera toggle fails', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    const outgoingEventCount = socket.outgoingEvents.length;
    const localMediaError = new Error('Camera permission was denied');
    mediaServices[0].toggleVideo.mockRejectedValueOnce(localMediaError);

    await expect(controller.toggleCamera()).rejects.toBe(localMediaError);

    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(true);
    expect(peerServices[0].replaceTrack).not.toHaveBeenCalled();
    expect(socket.outgoingEvents).toHaveLength(outgoingEventCount);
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

  it('publishes a device-ended track after a partial peer replacement failure', async () => {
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
    const outgoingEventCount = socket.outgoingEvents.length;
    const replacementError = new AggregateError(
      [new Error('Ended track replacement failed')],
      'Failed to replace video track for some peers',
    );
    peerServices[0].replaceTrack.mockImplementationOnce(async () => {
      peerServices[0].options.onPeerError({
        participantId: 'failed-peer',
        message: 'Peer video replacement failed',
      });

      throw replacementError;
    });

    await expect(mediaServices[0].endTrack('video')).resolves.toBeUndefined();

    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(false);
    expect(controller.getSnapshot().peerErrors).toEqual({
      'failed-peer': 'Peer video replacement failed',
    });
    expect(peerServices[0].replaceTrack).toHaveBeenCalledWith({
      kind: 'video',
      track: null,
    });
    expect(socket.outgoingEvents.slice(outgoingEventCount)).toContainEqual({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: { audioEnabled: true, videoEnabled: false },
    });
  });

  it('handles an unexpected ended-track replacement error without rejection', async () => {
    const mediaServices = [];
    const peerServices = [];
    const socket = createFakeSocket({ joinResponse: SUCCESSFUL_JOIN_RESPONSE });
    const controller = createRoomSessionController({
      roomId: 'room-one',
      displayName: 'Anna',
      socketFactory: () => socket,
      localMediaFactory: createFakeMediaFactory(mediaServices),
      peerManagerFactory: createFakePeerFactory(peerServices),
      webRtcSupportCheck: () => true,
    });
    await controller.join();
    const outgoingEventCount = socket.outgoingEvents.length;
    const replacementError = new Error('Unexpected sender replacement failure');
    peerServices[0].replaceTrack.mockRejectedValueOnce(replacementError);

    await expect(mediaServices[0].endTrack('video')).resolves.toBeUndefined();

    expect(controller.getSnapshot().mediaState.videoEnabled).toBe(false);
    expect(controller.getSnapshot().mediaWarnings).toContain(
      replacementError.message,
    );
    expect(socket.outgoingEvents.slice(outgoingEventCount)).toContainEqual({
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
