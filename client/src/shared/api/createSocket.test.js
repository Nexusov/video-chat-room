import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSocket } from './createSocket';

describe('createSocket', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the configured backend URL without enabling reconnection', () => {
    const socketServerUrl = 'https://backend.example.com';
    const socket = { id: 'socket' };
    const socketFactory = vi.fn(() => socket);
    vi.stubEnv('VITE_SOCKET_SERVER_URL', socketServerUrl);

    const result = createSocket({ socketFactory });

    expect(result).toBe(socket);
    expect(socketFactory).toHaveBeenCalledWith(
      socketServerUrl,
      expect.objectContaining({
        autoConnect: false,
        reconnection: false,
      }),
    );
  });

  it('keeps same-origin Socket.io when the backend URL is absent', () => {
    const socket = { id: 'socket' };
    const socketFactory = vi.fn(() => socket);
    vi.stubEnv('VITE_SOCKET_SERVER_URL', undefined);

    const result = createSocket({ socketFactory });

    expect(result).toBe(socket);
    expect(socketFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        autoConnect: false,
        reconnection: false,
      }),
    );
    expect(socketFactory.mock.calls[0]).toHaveLength(1);
  });
});
