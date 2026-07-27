import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOCKET_ACK_TIMEOUT_MILLISECONDS } from '../../../shared/config';
import { emitWithAcknowledgement } from './emitWithAcknowledgement';

afterEach(() => {
  vi.useRealTimers();
});

describe('emitWithAcknowledgement', () => {
  it('normalizes a successful server acknowledgement', async () => {
    const socket = {
      emit: vi.fn((event, payload, acknowledgement) => {
        acknowledgement({ ok: true, data: { accepted: true } });
      }),
    };

    await expect(
      emitWithAcknowledgement({
        socket,
        event: 'room:event',
        payload: { value: 'one' },
      }),
    ).resolves.toEqual({ ok: true, data: { accepted: true } });
  });

  it('times out once and ignores a late acknowledgement', async () => {
    vi.useFakeTimers();
    let acknowledge;
    const socket = {
      emit: vi.fn((event, payload, acknowledgement) => {
        acknowledge = acknowledgement;
      }),
    };
    const resultPromise = emitWithAcknowledgement({
      socket,
      event: 'room:event',
      payload: {},
    });

    await vi.advanceTimersByTimeAsync(SOCKET_ACK_TIMEOUT_MILLISECONDS);
    await expect(resultPromise).resolves.toMatchObject({
      ok: false,
      error: { code: 'REQUEST_TIMEOUT' },
    });

    acknowledge({ ok: true, data: { late: true } });
    await expect(resultPromise).resolves.toMatchObject({ ok: false });
  });
});
