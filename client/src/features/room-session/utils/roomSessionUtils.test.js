import { describe, expect, it } from 'vitest';
import { appendMessage } from './appendMessage';
import {
  createFailure,
  createSuccess,
  normalizeAcknowledgement,
} from './createActionResult';
import { upsertParticipant } from './upsertParticipant';

describe('room-session utilities', () => {
  it('creates stable public action results', () => {
    expect(createSuccess({ participantId: 'self' })).toEqual({
      ok: true,
      data: { participantId: 'self' },
    });
    expect(
      createFailure({ code: 'FAILED', message: 'Запрос отклонён' }),
    ).toEqual({
      ok: false,
      error: { code: 'FAILED', message: 'Запрос отклонён' },
    });
    expect(normalizeAcknowledgement(null)).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('upserts participants without mutating the source collection', () => {
    const participants = [{ id: 'one', displayName: 'Анна' }];
    const added = upsertParticipant({
      participants,
      participant: { id: 'two', displayName: 'Борис' },
    });
    const updated = upsertParticipant({
      participants: added,
      participant: { id: 'one', displayName: 'Анна', videoEnabled: false },
    });

    expect(added).toHaveLength(2);
    expect(updated[0]).toMatchObject({ id: 'one', videoEnabled: false });
    expect(participants).toEqual([{ id: 'one', displayName: 'Анна' }]);
  });

  it('appends a message once and ignores an absent message', () => {
    const message = { id: 'message-one', text: 'Привет' };
    const messages = appendMessage({ messages: [], message });

    expect(appendMessage({ messages, message })).toBe(messages);
    expect(appendMessage({ messages, message: null })).toBe(messages);
  });
});
