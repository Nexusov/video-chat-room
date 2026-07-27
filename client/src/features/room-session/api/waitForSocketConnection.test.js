import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOCKET_CONNECTION_TIMEOUT_MILLISECONDS } from '../../../shared/config';
import { waitForSocketConnection } from './waitForSocketConnection';

/** Creates a socket double that can complete through a selected event */
const createConnectionSocket = (completionEvent = '') => {
    const listeners = new Map();
    const socket = {
        on: vi.fn((event, listener) => {
            listeners.set(event, listener);
        }),
        off: vi.fn((event, listener) => {
            if (listeners.get(event) === listener) {
                listeners.delete(event);
            }
        }),
        connect: vi.fn(() => {
            listeners.get(completionEvent)?.();
        }),
    };

    return socket;
};

afterEach(() => {
    vi.useRealTimers();
});

describe('waitForSocketConnection', () => {
    it('connects manually and removes temporary listeners on success', async () => {
        const socket = createConnectionSocket('connect');

        await expect(waitForSocketConnection({ socket })).resolves.toMatchObject({
            ok: true,
        });
        expect(socket.connect).toHaveBeenCalledOnce();
        expect(socket.off).toHaveBeenCalledTimes(2);
    });

    it('returns a safe failure on connect_error', async () => {
        const socket = createConnectionSocket('connect_error');

        await expect(waitForSocketConnection({ socket })).resolves.toMatchObject({
            ok: false,
            error: { code: 'SERVER_UNAVAILABLE' },
        });
    });

    it('times out and removes temporary listeners', async () => {
        vi.useFakeTimers();
        const socket = createConnectionSocket();
        const resultPromise = waitForSocketConnection({ socket });

        await vi.advanceTimersByTimeAsync(SOCKET_CONNECTION_TIMEOUT_MILLISECONDS);

        await expect(resultPromise).resolves.toMatchObject({
            ok: false,
            error: { code: 'SERVER_UNAVAILABLE' },
        });
        expect(socket.off).toHaveBeenCalledTimes(2);
    });
});

