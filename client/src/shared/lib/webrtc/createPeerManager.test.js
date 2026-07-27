import { describe, expect, it, vi } from 'vitest';

import { MEDIA_KIND } from '../../config/constants';
import { createPeerManager } from './createPeerManager';

class FakeSender {
    /** Creates a sender test double that records every replacement */
    constructor() {
        this.replacedTracks = [];
    }

    /** Records a stable sender track replacement */
    async replaceTrack(track) {
        this.replacedTracks.push(track);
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
        const transceiver = { kind, sender: new FakeSender() };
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

describe('createPeerManager', () => {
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
        expect(FakePeerConnection.instances[0].transceivers.map(({ kind }) => kind)).toEqual([
            MEDIA_KIND.AUDIO,
            MEDIA_KIND.VIDEO,
        ]);
        expect(manager.getPeerCount()).toBe(1);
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

