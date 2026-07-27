import { describe, expect, it, vi } from 'vitest';
import { serializeDescription } from './serializeDescription';
import { serializeIceCandidate } from './serializeIceCandidate';

describe('WebRTC signal serializers', () => {
  it('serializes a description without browser-specific fields', () => {
    expect(
      serializeDescription({
        type: 'offer',
        sdp: 'offer-sdp',
        browserField: 'ignored',
      }),
    ).toEqual({ type: 'offer', sdp: 'offer-sdp' });
  });

  it('uses the browser candidate toJSON contract when available', () => {
    const serializedCandidate = { candidate: 'candidate-json', sdpMid: '0' };
    const toJSON = vi.fn(() => serializedCandidate);

    expect(serializeIceCandidate({ toJSON })).toBe(serializedCandidate);
    expect(toJSON).toHaveBeenCalledOnce();
  });

  it('falls back to the signaling candidate fields', () => {
    expect(
      serializeIceCandidate({
        candidate: 'candidate-fallback',
        sdpMid: 'video',
        sdpMLineIndex: 1,
        usernameFragment: 'fragment',
      }),
    ).toEqual({
      candidate: 'candidate-fallback',
      sdpMid: 'video',
      sdpMLineIndex: 1,
      usernameFragment: 'fragment',
    });
  });
});
