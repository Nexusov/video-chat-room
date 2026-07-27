import { vi } from 'vitest';
import { SOCKET_EVENTS } from '../../../shared/api';

/** Creates a peer-manager test double with attempt-scoped signaling */
export const createFakePeerFactory = (services) => (options) => {
    const service = {
        options,
        close: vi.fn(),
        createOffer: vi.fn(async (participantId) =>
            options.sendSignal({
                event: SOCKET_EVENTS.WEBRTC_OFFER,
                payload: {
                    targetParticipantId: participantId,
                    description: { type: 'offer', sdp: 'offer' },
                },
            }),
        ),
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

