import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SOCKET_EVENTS } from '../../api/socketEvents';
import { MEDIA_KIND } from '../../config/constants';
import { createPeerManager } from './createPeerManager';

class FakeSender {
  static replacementHandler = null;

  /** Creates a sender test double that records every replacement */
  constructor(kind) {
    this.kind = kind;
    this.track = null;
    this.replacedTracks = [];
  }

  /** Records a stable sender track replacement */
  async replaceTrack(track) {
    this.replacedTracks.push(track);
    await FakeSender.replacementHandler?.({ sender: this, track });
    this.track = track;
  }
}

class FakePeerConnection {
  static instances = [];

  /** Creates a peer connection test double with observable operations */
  constructor() {
    this.transceivers = [];
    this.remoteDescription = null;
    this.localDescription = null;
    this.addedCandidates = [];
    this.connectionState = 'new';
    this.closed = false;
    this.senderTracksAtAnswer = [];
    FakePeerConnection.instances.push(this);
  }

  /** Creates one stable transceiver for the requested media kind */
  addTransceiver(kind, { direction } = {}) {
    const transceiver = {
      direction,
      kind,
      origin: 'local',
      receiver: { track: { kind } },
      sender: new FakeSender(kind),
    };
    this.transceivers.push(transceiver);

    return transceiver;
  }

  /** Returns every transceiver currently negotiated on the fake peer */
  getTransceivers() {
    return this.transceivers;
  }

  /** Creates a deterministic offer */
  async createOffer() {
    return { type: 'offer', sdp: 'offer-sdp' };
  }

  /** Creates a deterministic answer */
  async createAnswer() {
    this.senderTracksAtAnswer = this.transceivers.map(
      ({ sender }) => sender.track,
    );

    return { type: 'answer', sdp: 'answer-sdp' };
  }

  /** Stores the local test description */
  async setLocalDescription(description) {
    this.localDescription = description;
  }

  /** Stores the remote test description */
  async setRemoteDescription(description) {
    this.remoteDescription = description;

    if (description.type !== 'offer') {
      return;
    }

    [MEDIA_KIND.AUDIO, MEDIA_KIND.VIDEO].forEach((kind) => {
      this.transceivers.push({
        direction: 'recvonly',
        kind,
        origin: 'remote-offer',
        receiver: { track: { kind } },
        sender: new FakeSender(kind),
      });
    });
  }

  /** Records a candidate while allowing one malformed candidate to fail */
  async addIceCandidate(candidate) {
    this.addedCandidates.push(candidate);

    if (candidate.candidate === 'bad') {
      throw new Error('Bad candidate');
    }
  }

  /** Marks the peer as closed */
  close() {
    this.closed = true;
  }
}

class FakeMediaStream {
  /** Creates an empty remote stream test double */
  constructor() {
    this.tracks = [];
  }

  /** Returns current remote tracks */
  getTracks() {
    return this.tracks;
  }

  /** Adds one remote track */
  addTrack(track) {
    this.tracks.push(track);
  }
}

/** Creates a manually controlled promise for replacement-order tests */
const createDeferred = () => {
  let resolvePromise;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });

  return { promise, resolve: resolvePromise };
};

describe('createPeerManager', () => {
  beforeEach(() => {
    FakePeerConnection.instances = [];
    FakeSender.replacementHandler = null;
  });

  it('reuses one peer and creates exactly two stable transceivers', async () => {
    FakePeerConnection.instances = [];
    const manager = createPeerManager({
      getLocalTrack: (kind) => ({ kind }),
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await manager.createOffer('participant-one');
    await manager.createOffer('participant-one');

    expect(FakePeerConnection.instances).toHaveLength(1);
    expect(
      FakePeerConnection.instances[0].transceivers.map(({ kind }) => kind),
    ).toEqual([MEDIA_KIND.AUDIO, MEDIA_KIND.VIDEO]);
    expect(manager.getPeerCount()).toBe(1);
  });

  it('uses separate transceiver lifecycles for offerer and answerer peers', async () => {
    const audioTrack = { id: 'local-audio', kind: MEDIA_KIND.AUDIO };
    const videoTrack = { id: 'local-video', kind: MEDIA_KIND.VIDEO };
    const manager = createPeerManager({
      getLocalTrack: (kind) =>
        kind === MEDIA_KIND.AUDIO ? audioTrack : videoTrack,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await manager.createOffer('existing-participant');
    await manager.handleOffer({
      sourceParticipantId: 'new-participant',
      description: { type: 'offer', sdp: 'remote-offer' },
    });

    const [offererPeer, answererPeer] = FakePeerConnection.instances;
    expect(offererPeer.transceivers).toHaveLength(2);
    expect(offererPeer.transceivers.map(({ origin }) => origin)).toEqual([
      'local',
      'local',
    ]);
    expect(answererPeer.transceivers).toHaveLength(2);
    expect(answererPeer.transceivers.map(({ origin }) => origin)).toEqual([
      'remote-offer',
      'remote-offer',
    ]);
    expect(answererPeer.transceivers.map(({ direction }) => direction)).toEqual(
      ['sendrecv', 'sendrecv'],
    );
    expect(answererPeer.senderTracksAtAnswer).toEqual([audioTrack, videoTrack]);
  });

  it('recreates an offerer peer after an initial video replacement failure', async () => {
    const replacementError = new Error('Initial video replacement failed');
    const sendSignal = vi.fn(async () => ({ ok: true }));
    const onPeerError = vi.fn();
    let shouldFailReplacement = true;
    FakeSender.replacementHandler = ({ sender }) => {
      const shouldFailVideoReplacement =
        sender.kind === MEDIA_KIND.VIDEO && shouldFailReplacement;

      if (shouldFailVideoReplacement) {
        shouldFailReplacement = false;

        return Promise.reject(replacementError);
      }

      return Promise.resolve();
    };
    const manager = createPeerManager({
      getLocalTrack: (kind) => ({ kind }),
      sendSignal,
      onPeerError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await expect(manager.createOffer('participant-one')).rejects.toBe(
      replacementError,
    );
    const [failedPeer] = FakePeerConnection.instances;

    expect(sendSignal).not.toHaveBeenCalled();
    expect(manager.getPeer('participant-one')).toBeNull();
    expect(failedPeer.closed).toBe(true);
    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerError).toHaveBeenLastCalledWith(
      expect.objectContaining({
        participantId: 'participant-one',
        error: replacementError,
      }),
    );

    await manager.createOffer('participant-one');

    expect(FakePeerConnection.instances).toHaveLength(2);
    expect(manager.getPeer('participant-one')).toBe(
      FakePeerConnection.instances[1],
    );
    expect(sendSignal).toHaveBeenCalledTimes(1);
    expect(sendSignal).toHaveBeenCalledWith(
      expect.objectContaining({ event: SOCKET_EVENTS.WEBRTC_OFFER }),
    );
  });

  it('recreates an offerer peer after sending the first offer fails', async () => {
    const signalingError = new Error('Offer signaling failed');
    const onPeerError = vi.fn();
    let shouldFailSignaling = true;
    const sendSignal = vi.fn(async () => {
      if (shouldFailSignaling) {
        shouldFailSignaling = false;
        throw signalingError;
      }

      return { ok: true };
    });
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal,
      onPeerError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await expect(manager.createOffer('participant-one')).rejects.toBe(
      signalingError,
    );
    const [failedPeer] = FakePeerConnection.instances;

    expect(manager.getPeer('participant-one')).toBeNull();
    expect(failedPeer.closed).toBe(true);
    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerError).toHaveBeenCalledWith(
      expect.objectContaining({
        participantId: 'participant-one',
        error: signalingError,
      }),
    );

    await expect(manager.createOffer('participant-one')).resolves.toEqual({
      ok: true,
    });

    expect(FakePeerConnection.instances).toHaveLength(2);
    expect(manager.getPeer('participant-one')).toBe(
      FakePeerConnection.instances[1],
    );
    expect(
      FakePeerConnection.instances[1].transceivers.map(({ kind }) => kind),
    ).toEqual([MEDIA_KIND.AUDIO, MEDIA_KIND.VIDEO]);
    expect(sendSignal).toHaveBeenCalledTimes(2);
  });

  it('recreates an answerer peer after an initial video replacement failure', async () => {
    const replacementError = new Error('Initial video replacement failed');
    const sendSignal = vi.fn(async () => ({ ok: true }));
    const onPeerError = vi.fn();
    let shouldFailReplacement = true;
    FakeSender.replacementHandler = ({ sender }) => {
      const shouldFailVideoReplacement =
        sender.kind === MEDIA_KIND.VIDEO && shouldFailReplacement;

      if (shouldFailVideoReplacement) {
        shouldFailReplacement = false;

        return Promise.reject(replacementError);
      }

      return Promise.resolve();
    };
    const manager = createPeerManager({
      getLocalTrack: (kind) => ({ kind }),
      sendSignal,
      onPeerError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await expect(
      manager.handleOffer({
        sourceParticipantId: 'participant-one',
        description: { type: 'offer', sdp: 'remote-offer' },
      }),
    ).rejects.toBe(replacementError);
    const [failedPeer] = FakePeerConnection.instances;

    expect(sendSignal).not.toHaveBeenCalled();
    expect(manager.getPeer('participant-one')).toBeNull();
    expect(failedPeer.closed).toBe(true);
    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerError).toHaveBeenLastCalledWith(
      expect.objectContaining({
        participantId: 'participant-one',
        error: replacementError,
      }),
    );

    await manager.handleOffer({
      sourceParticipantId: 'participant-one',
      description: { type: 'offer', sdp: 'retry-remote-offer' },
    });

    expect(FakePeerConnection.instances).toHaveLength(2);
    expect(manager.getPeer('participant-one')).toBe(
      FakePeerConnection.instances[1],
    );
    expect(sendSignal).toHaveBeenCalledTimes(1);
    expect(sendSignal).toHaveBeenCalledWith(
      expect.objectContaining({ event: SOCKET_EVENTS.WEBRTC_ANSWER }),
    );
    expect(onPeerError).toHaveBeenCalledTimes(1);
  });

  it('removes an offerer peer when applying its answer fails', async () => {
    const answerError = new Error('Remote answer failed');
    const onPeerError = vi.fn();
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      onPeerError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    const failedPeer = manager.getPeer('participant-one');
    failedPeer.setRemoteDescription = vi.fn(async () => {
      throw answerError;
    });

    await expect(
      manager.handleAnswer({
        sourceParticipantId: 'participant-one',
        description: { type: 'answer', sdp: 'remote-answer' },
      }),
    ).rejects.toBe(answerError);

    expect(manager.getPeer('participant-one')).toBeNull();
    expect(failedPeer.closed).toBe(true);
    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerError).toHaveBeenCalledWith(
      expect.objectContaining({
        participantId: 'participant-one',
        error: answerError,
      }),
    );
  });

  it('places the current local tracks in every peer sender', async () => {
    const audioTrack = { id: 'local-audio', kind: MEDIA_KIND.AUDIO };
    const videoTrack = { id: 'local-video', kind: MEDIA_KIND.VIDEO };
    const manager = createPeerManager({
      getLocalTrack: (kind) =>
        kind === MEDIA_KIND.AUDIO ? audioTrack : videoTrack,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });

    await manager.createOffer('participant-one');
    await manager.handleOffer({
      sourceParticipantId: 'participant-two',
      description: { type: 'offer', sdp: 'remote-offer' },
    });

    for (const peerConnection of FakePeerConnection.instances) {
      const audioSender = peerConnection.transceivers.find(
        ({ kind }) => kind === MEDIA_KIND.AUDIO,
      ).sender;
      const videoSender = peerConnection.transceivers.find(
        ({ kind }) => kind === MEDIA_KIND.VIDEO,
      ).sender;

      expect(audioSender.track).toBe(audioTrack);
      expect(videoSender.track).toBe(videoTrack);
    }
  });

  it('replaces the video track across every peer without touching audio senders', async () => {
    const initialAudioTrack = { id: 'initial-audio', kind: MEDIA_KIND.AUDIO };
    const initialVideoTrack = { id: 'initial-video', kind: MEDIA_KIND.VIDEO };
    const freshVideoTrack = { id: 'fresh-video', kind: MEDIA_KIND.VIDEO };
    const manager = createPeerManager({
      getLocalTrack: (kind) =>
        kind === MEDIA_KIND.AUDIO ? initialAudioTrack : initialVideoTrack,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    await manager.handleOffer({
      sourceParticipantId: 'participant-two',
      description: { type: 'offer', sdp: 'remote-offer' },
    });

    await manager.replaceTrack({ kind: MEDIA_KIND.VIDEO, track: null });
    await manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: freshVideoTrack,
    });

    for (const peerConnection of FakePeerConnection.instances) {
      const audioSender = peerConnection.transceivers.find(
        ({ kind }) => kind === MEDIA_KIND.AUDIO,
      ).sender;
      const videoSender = peerConnection.transceivers.find(
        ({ kind }) => kind === MEDIA_KIND.VIDEO,
      ).sender;

      expect(audioSender.replacedTracks).toEqual([initialAudioTrack]);
      expect(videoSender.replacedTracks).toEqual([
        initialVideoTrack,
        null,
        freshVideoTrack,
      ]);
      expect(videoSender.track).toBe(freshVideoTrack);
    }
  });

  it('waits for every peer and reports aggregate replacement failures', async () => {
    const delayedReplacement = createDeferred();
    const replacementError = new Error('First peer replacement failed');
    const freshVideoTrack = { id: 'fresh-video', kind: MEDIA_KIND.VIDEO };
    const onPeerError = vi.fn();
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      onPeerError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    await manager.createOffer('participant-two');
    const [firstPeer, secondPeer] = FakePeerConnection.instances;
    const firstVideoSender = firstPeer.transceivers.find(
      ({ kind }) => kind === MEDIA_KIND.VIDEO,
    ).sender;
    const secondVideoSender = secondPeer.transceivers.find(
      ({ kind }) => kind === MEDIA_KIND.VIDEO,
    ).sender;
    FakeSender.replacementHandler = ({ sender, track }) => {
      if (track !== freshVideoTrack) {
        return Promise.resolve();
      }

      if (sender === firstVideoSender) {
        return Promise.reject(replacementError);
      }

      if (sender === secondVideoSender) {
        return delayedReplacement.promise;
      }

      return Promise.resolve();
    };
    let replacementResult = null;
    const replacementPromise = manager
      .replaceTrack({ kind: MEDIA_KIND.VIDEO, track: freshVideoTrack })
      .then(
        () => {
          replacementResult = { status: 'fulfilled' };

          return replacementResult;
        },
        (error) => {
          replacementResult = { error, status: 'rejected' };

          return replacementResult;
        },
      );

    await vi.waitFor(() => {
      expect(secondVideoSender.replacedTracks).toContain(freshVideoTrack);
    });
    await Promise.resolve();

    expect(replacementResult).toBeNull();

    delayedReplacement.resolve();
    const result = await replacementPromise;

    expect(result.status).toBe('rejected');
    expect(result.error).toBeInstanceOf(AggregateError);
    expect(result.error.errors).toEqual([replacementError]);
    expect(secondVideoSender.track).toBe(freshVideoTrack);
    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerError).toHaveBeenCalledWith(
      expect.objectContaining({
        participantId: 'participant-one',
        error: replacementError,
      }),
    );
  });

  it('continues the sender queue after a failed replacement', async () => {
    const replacementError = new Error('Camera replacement failed');
    const failedVideoTrack = { id: 'failed-video', kind: MEDIA_KIND.VIDEO };
    const recoveryVideoTrack = {
      id: 'recovery-video',
      kind: MEDIA_KIND.VIDEO,
    };
    FakeSender.replacementHandler = ({ track }) => {
      if (track === failedVideoTrack) {
        return Promise.reject(replacementError);
      }

      return Promise.resolve();
    };
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    const videoSender = FakePeerConnection.instances[0].transceivers.find(
      ({ kind }) => kind === MEDIA_KIND.VIDEO,
    ).sender;

    const failedReplacementPromise = manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: failedVideoTrack,
    });
    const recoveryReplacementPromise = manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: recoveryVideoTrack,
    });

    await expect(failedReplacementPromise).rejects.toMatchObject({
      errors: [replacementError],
    });
    await expect(recoveryReplacementPromise).resolves.toBeUndefined();
    expect(videoSender.replacedTracks).toEqual([
      null,
      failedVideoTrack,
      recoveryVideoTrack,
    ]);
    expect(videoSender.track).toBe(recoveryVideoTrack);
  });

  it('recovers a connection error only after the current peer reconnects', async () => {
    const onPeerError = vi.fn();
    const onPeerRecovered = vi.fn();
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      onPeerError,
      onPeerRecovered,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    const peerConnection = manager.getPeer('participant-one');
    const handleConnectionStateChange = peerConnection.onconnectionstatechange;

    peerConnection.connectionState = 'failed';
    handleConnectionStateChange();
    await manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: { id: 'fresh-video', kind: MEDIA_KIND.VIDEO },
    });

    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerRecovered).not.toHaveBeenCalled();

    peerConnection.connectionState = 'connected';
    handleConnectionStateChange();

    expect(onPeerRecovered).toHaveBeenCalledTimes(1);
    expect(onPeerRecovered).toHaveBeenCalledWith({
      participantId: 'participant-one',
    });

    manager.removePeer('participant-one');
    peerConnection.connectionState = 'failed';
    handleConnectionStateChange();
    peerConnection.connectionState = 'connected';
    handleConnectionStateChange();

    expect(onPeerError).toHaveBeenCalledTimes(1);
    expect(onPeerRecovered).toHaveBeenCalledTimes(1);
  });

  it('does not let delayed peer setup overwrite a newer camera track', async () => {
    const initialReplacement = createDeferred();
    const freshVideoTrack = { id: 'fresh-video', kind: MEDIA_KIND.VIDEO };
    FakeSender.replacementHandler = ({ sender, track }) => {
      const isInitialVideoReplacement =
        sender.kind === MEDIA_KIND.VIDEO && track === null;

      if (isInitialVideoReplacement) {
        return initialReplacement.promise;
      }

      return Promise.resolve();
    };
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    const offerPromise = manager.createOffer('participant-one');
    await vi.waitFor(() => {
      expect(FakePeerConnection.instances).toHaveLength(1);
    });
    const videoSender = FakePeerConnection.instances[0].transceivers.find(
      ({ kind }) => kind === MEDIA_KIND.VIDEO,
    ).sender;
    await vi.waitFor(() => {
      expect(videoSender.replacedTracks).toEqual([null]);
    });

    const cameraReplacementPromise = manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: freshVideoTrack,
    });
    await Promise.resolve();

    expect(videoSender.replacedTracks).toEqual([null]);

    initialReplacement.resolve();
    await Promise.all([offerPromise, cameraReplacementPromise]);

    expect(videoSender.replacedTracks).toEqual([null, freshVideoTrack]);
    expect(videoSender.track).toBe(freshVideoTrack);
  });

  it('skips queued replacements after their peer is removed', async () => {
    const initialReplacement = createDeferred();
    const freshVideoTrack = { id: 'fresh-video', kind: MEDIA_KIND.VIDEO };
    const sendSignal = vi.fn(async () => ({ ok: true }));
    const onPeerError = vi.fn();
    const onPeerRecovered = vi.fn();
    FakeSender.replacementHandler = ({ sender, track }) => {
      const isInitialVideoReplacement =
        sender.kind === MEDIA_KIND.VIDEO && track === null;

      if (isInitialVideoReplacement) {
        return initialReplacement.promise;
      }

      return Promise.resolve();
    };
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal,
      onPeerError,
      onPeerRecovered,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    const offerPromise = manager.createOffer('participant-one');
    await vi.waitFor(() => {
      expect(FakePeerConnection.instances).toHaveLength(1);
    });
    const videoSender = FakePeerConnection.instances[0].transceivers.find(
      ({ kind }) => kind === MEDIA_KIND.VIDEO,
    ).sender;
    await vi.waitFor(() => {
      expect(videoSender.replacedTracks).toEqual([null]);
    });
    const cameraReplacementPromise = manager.replaceTrack({
      kind: MEDIA_KIND.VIDEO,
      track: freshVideoTrack,
    });

    manager.removePeer('participant-one');
    initialReplacement.resolve();
    await Promise.all([offerPromise, cameraReplacementPromise]);

    expect(videoSender.replacedTracks).toEqual([null]);
    expect(sendSignal).not.toHaveBeenCalled();
    expect(onPeerError).not.toHaveBeenCalled();
    expect(onPeerRecovered).not.toHaveBeenCalled();
  });

  it('queues early ICE and isolates one failed candidate while flushing the rest', async () => {
    FakePeerConnection.instances = [];
    const onIceCandidateError = vi.fn();
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      onIceCandidateError,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.handleIceCandidate({
      sourceParticipantId: 'participant-one',
      candidate: { candidate: 'bad' },
    });
    await manager.handleIceCandidate({
      sourceParticipantId: 'participant-one',
      candidate: { candidate: 'good' },
    });

    expect(manager.getPendingIceCandidateCount('participant-one')).toBe(2);

    await manager.handleOffer({
      sourceParticipantId: 'participant-one',
      description: { type: 'offer', sdp: 'remote-offer' },
    });

    expect(FakePeerConnection.instances[0].addedCandidates).toEqual([
      { candidate: 'bad' },
      { candidate: 'good' },
    ]);
    expect(manager.getPendingIceCandidateCount('participant-one')).toBe(0);
    expect(onIceCandidateError).toHaveBeenCalledTimes(1);
  });

  it('publishes remote receiver-track changes and removes their listeners', async () => {
    const onRemoteStream = vi.fn();
    const remoteVideoTrack = new EventTarget();
    remoteVideoTrack.id = 'remote-video';
    remoteVideoTrack.kind = MEDIA_KIND.VIDEO;
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      onRemoteStream,
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');
    const peerConnection = manager.getPeer('participant-one');

    peerConnection.ontrack({ track: remoteVideoTrack, streams: [] });
    remoteVideoTrack.dispatchEvent(new Event('unmute'));

    expect(onRemoteStream).toHaveBeenCalledTimes(2);

    manager.removePeer('participant-one');
    remoteVideoTrack.dispatchEvent(new Event('mute'));

    expect(onRemoteStream).toHaveBeenCalledTimes(2);
  });

  it('closes peer connections idempotently', async () => {
    FakePeerConnection.instances = [];
    const manager = createPeerManager({
      getLocalTrack: () => null,
      sendSignal: vi.fn(async () => ({ ok: true })),
      PeerConnectionConstructor: FakePeerConnection,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.createOffer('participant-one');

    manager.close();
    manager.close();

    expect(FakePeerConnection.instances[0].closed).toBe(true);
    expect(manager.getPeerCount()).toBe(0);
  });
});
