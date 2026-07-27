import { describe, expect, it, vi } from 'vitest';
import { stopMediaStream } from './stopMediaStream';

describe('stopMediaStream', () => {
  it('detaches and stops every track from a discarded stream', () => {
    const tracks = [
      { onended: vi.fn(), stop: vi.fn() },
      { onended: vi.fn(), stop: vi.fn() },
    ];

    stopMediaStream({ getTracks: () => tracks });

    tracks.forEach((track) => {
      expect(track.onended).toBeNull();
      expect(track.stop).toHaveBeenCalledOnce();
    });
  });
});
