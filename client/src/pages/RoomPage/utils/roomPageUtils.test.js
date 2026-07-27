import { describe, expect, it } from 'vitest';
import { getDisplayedParticipants } from './getDisplayedParticipants';
import { normalizeMediaWarnings } from './normalizeMediaWarnings';

describe('RoomPage utilities', () => {
  it('normalizes string and structured media warnings', () => {
    expect(
      normalizeMediaWarnings([
        'Микрофон недоступен',
        { code: 'VIDEO_UNAVAILABLE', message: 'Камера недоступна' },
      ]),
    ).toEqual([
      {
        key: 'Микрофон недоступен-0',
        message: 'Микрофон недоступен',
      },
      {
        key: 'VIDEO_UNAVAILABLE-1',
        message: 'Камера недоступна',
      },
    ]);
  });

  it('overrides only the self participant with local media state', () => {
    const remoteParticipant = {
      id: 'remote',
      displayName: 'Борис',
      audioEnabled: true,
      videoEnabled: true,
    };
    const displayedParticipants = getDisplayedParticipants({
      participants: [
        {
          id: 'self',
          displayName: 'Анна',
          audioEnabled: true,
          videoEnabled: true,
        },
        remoteParticipant,
      ],
      selfParticipantId: 'self',
      mediaState: { audioEnabled: false, videoEnabled: false },
    });

    expect(displayedParticipants[0]).toMatchObject({
      id: 'self',
      audioEnabled: false,
      videoEnabled: false,
    });
    expect(displayedParticipants[1]).toBe(remoteParticipant);
  });
});
