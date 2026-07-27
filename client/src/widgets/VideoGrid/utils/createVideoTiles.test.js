import { describe, expect, it, vi } from 'vitest';
import { createVideoTiles } from './createVideoTiles';

const PARTICIPANTS = [
  { id: 'remote', displayName: 'Борис' },
  { id: 'self', displayName: 'Анна' },
];

describe('createVideoTiles', () => {
  it('orders self first and resolves each stream without sharing peer errors', () => {
    const remoteStream = { id: 'remote-stream' };
    const getRemoteStream = vi.fn(() => remoteStream);
    const tiles = createVideoTiles({
      participants: PARTICIPANTS,
      selfParticipantId: 'self',
      localStream: { id: 'local-stream' },
      getRemoteStream,
      peerErrors: { remote: 'ICE failed' },
    });

    expect(tiles.map(({ participant }) => participant.id)).toEqual([
      'self',
      'remote',
    ]);
    expect(tiles[0]).toMatchObject({
      isSelf: true,
      stream: { id: 'local-stream' },
      peerError: '',
    });
    expect(tiles[1]).toMatchObject({
      isSelf: false,
      stream: remoteStream,
      peerError: 'ICE failed',
    });
    expect(getRemoteStream).toHaveBeenCalledWith('remote');
  });

  it('keeps remote order when the local participant is absent', () => {
    const tiles = createVideoTiles({
      participants: PARTICIPANTS.slice(0, 1),
      selfParticipantId: 'missing-self',
      localStream: null,
      getRemoteStream: vi.fn(() => null),
      peerErrors: {},
    });

    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ isSelf: false, stream: null });
  });
});
