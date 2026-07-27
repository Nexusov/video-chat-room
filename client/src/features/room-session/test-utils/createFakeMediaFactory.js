import { vi } from 'vitest';

/** Creates a local-media test double with controllable state changes */
export const createFakeMediaFactory = (services) => (callbacks) => {
    let state = { audioEnabled: true, videoEnabled: true };
    let stopped = false;
    const service = {
        initialize: vi.fn(async () => {
            callbacks.onStateChange(state);

            return { stream: {}, state, warnings: [] };
        }),
        getState: () => state,
        getStream: () => ({ id: 'local-stream' }),
        getTrack: (kind) => (state[`${kind}Enabled`] ? { kind } : null),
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

