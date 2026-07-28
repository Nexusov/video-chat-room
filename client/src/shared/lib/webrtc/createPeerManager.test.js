import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    FakePeerConnection.instances.push(this);
  }

  /** Creates one stable transceiver for the requested media kind */
  addTransceiver(kind) {
    const transceiver = { kind, sender: new FakeSender(kind) };
    this.transceivers.push(transceiver);

    return transceiver;
  }

  /** Creates a deterministic offer */
  async createOffer() {
    return { type: 'offer', sdp: 'offer-sdp' };
  }

  /** Creates a deterministic answer */
  async createAnswer() {
    return { type: 'answer', sdp: 'answer-sdp' };
  }

  /** Stores the local test description */
  async setLocalDescription(description) {
    this.localDescription = description;
  }

  /** Stores the remote test description */
  async setRemoteDescription(description) {
    this.remoteDescription = description;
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
    await manager.createOffer('participant-two');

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
