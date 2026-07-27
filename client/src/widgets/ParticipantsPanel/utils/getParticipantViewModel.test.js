import { describe, expect, it } from 'vitest';
import { getParticipantViewModel } from './getParticipantViewModel';

describe('getParticipantViewModel', () => {
  it('builds self and media labels outside the participant JSX', () => {
    const viewModel = getParticipantViewModel({
      participant: {
        id: 'self-participant',
        displayName: 'анна',
        audioEnabled: false,
        videoEnabled: true,
      },
      selfParticipantId: 'self-participant',
    });

    expect(viewModel).toEqual({
      id: 'self-participant',
      avatarLetter: 'А',
      participantLabel: 'анна (Вы)',
      microphone: {
        enabled: false,
        label: 'Без микрофона',
        title: 'Микрофон выключен',
      },
      camera: {
        enabled: true,
        label: 'Камера',
        title: 'Камера включена',
      },
    });
  });

  it('keeps a remote participant label unchanged', () => {
    const viewModel = getParticipantViewModel({
      participant: {
        id: 'remote-participant',
        displayName: 'Борис',
        audioEnabled: true,
        videoEnabled: false,
      },
      selfParticipantId: 'self-participant',
    });

    expect(viewModel.participantLabel).toBe('Борис');
    expect(viewModel.camera.title).toBe('Камера выключена');
  });
});
