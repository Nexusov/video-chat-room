import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ParticipantListItem } from './ParticipantListItem';

const PARTICIPANT_VIEW_MODEL = {
  id: 'participant-id',
  avatarLetter: 'А',
  participantLabel: 'Анна',
  microphone: {
    enabled: false,
    title: 'Микрофон выключен',
  },
  camera: {
    enabled: true,
    title: 'Камера включена',
  },
};

/** Renders one participant list item inside its semantic list container */
const renderParticipantListItem = () =>
  render(
    <ul>
      <ParticipantListItem participantViewModel={PARTICIPANT_VIEW_MODEL} />
    </ul>,
  );

describe('ParticipantListItem', () => {
  it('renders accessible Lucide media-state icons without visible status text', () => {
    renderParticipantListItem();

    const microphoneStatus = screen.getByRole('img', {
      name: 'Микрофон выключен',
    });
    const cameraStatus = screen.getByRole('img', { name: 'Камера включена' });

    expect(
      microphoneStatus.querySelector('.lucide-mic-off'),
    ).toBeInTheDocument();
    expect(cameraStatus.querySelector('.lucide-video')).toBeInTheDocument();
    expect(screen.queryByText('Без микрофона')).not.toBeInTheDocument();
    expect(screen.queryByText('Камера')).not.toBeInTheDocument();
  });
});
