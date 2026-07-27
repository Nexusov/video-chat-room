import { describe, expect, it, vi } from 'vitest';

import { createSocket } from './createSocket';

describe('createSocket', () => {
  it('disables automatic connection and reconnection', () => {
    const socket = { id: 'socket' };
    const socketFactory = vi.fn(() => socket);

    const result = createSocket({ socketFactory });

    expect(result).toBe(socket);
    expect(socketFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        autoConnect: false,
        reconnection: false,
      }),
    );
  });
});
