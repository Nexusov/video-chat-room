import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VideoGrid } from './VideoGrid';
import styles from './VideoGrid.module.scss';

const GRID_LAYOUT_CASES = [
  { participantCount: 1, expectedClassName: styles.participants1 },
  { participantCount: 2, expectedClassName: styles.participants2 },
  { participantCount: 3, expectedClassName: styles.participants3 },
  { participantCount: 4, expectedClassName: styles.participants4 },
];

const PARTICIPANTS = [
  {
    id: 'self-participant',
    displayName: 'Егор',
    audioEnabled: true,
    videoEnabled: true,
  },
  {
    id: 'remote-participant',
    displayName: 'Александр',
    audioEnabled: false,
    videoEnabled: false,
  },
];

/** Creates participants for checking each responsive grid density */
const createParticipants = (participantCount) => {
  return [...Array(participantCount).keys()].map((participantIndex) => ({
    id: `participant-${participantIndex}`,
    displayName: `Participant ${participantIndex}`,
    audioEnabled: false,
    videoEnabled: false,
  }));
};

describe('VideoGrid', () => {
  it.each(GRID_LAYOUT_CASES)(
    'uses the expected layout for $participantCount participants',
    ({ participantCount, expectedClassName }) => {
      const { container } = render(
        <VideoGrid
          getRemoteStream={() => null}
          localStream={null}
          onPlaybackBlocked={vi.fn()}
          participants={createParticipants(participantCount)}
          peerErrors={{}}
          selfParticipantId="missing-self"
        />,
      );

      expect(container.querySelector('section')).toHaveClass(expectedClassName);
    },
  );

  it('keeps the same layout class when a participant toggles the camera', () => {
    const participants = createParticipants(2);
    const { container, rerender } = render(
      <VideoGrid
        getRemoteStream={() => null}
        localStream={null}
        onPlaybackBlocked={vi.fn()}
        participants={participants}
        peerErrors={{}}
        selfParticipantId="missing-self"
      />,
    );
    const grid = container.querySelector('section');

    rerender(
      <VideoGrid
        getRemoteStream={() => null}
        localStream={null}
        onPlaybackBlocked={vi.fn()}
        participants={participants.map((participant) => ({
          ...participant,
          videoEnabled: true,
        }))}
        peerErrors={{}}
        selfParticipantId="missing-self"
      />,
    );

    expect(grid).toHaveClass(styles.participants2);
  });

  it('renders a self-view and remote media placeholders', () => {
    render(
      <VideoGrid
        getRemoteStream={() => null}
        localStream={{ id: 'local-stream' }}
        onPlaybackBlocked={vi.fn()}
        participants={PARTICIPANTS}
        peerErrors={{}}
        selfParticipantId="self-participant"
      />,
    );

    expect(screen.getByText('Егор (Вы)')).toBeVisible();
    expect(screen.getByText('Александр')).toBeVisible();
    expect(screen.getByLabelText('Микрофон выключен')).toBeVisible();
    expect(screen.getAllByText('Камера выключена')).toHaveLength(1);
  });

  it('isolates a peer connection error to its tile', () => {
    render(
      <VideoGrid
        getRemoteStream={() => null}
        localStream={null}
        onPlaybackBlocked={vi.fn()}
        participants={PARTICIPANTS}
        peerErrors={{ 'remote-participant': 'ICE failed' }}
        selfParticipantId="self-participant"
      />,
    );

    expect(
      screen.getByText(
        'Не удалось установить медиасоединение с этим участником',
      ),
    ).toBeVisible();
  });

  it('reports a blocked autoplay attempt for an audio-only stream', async () => {
    const handlePlaybackBlocked = vi.fn();
    const autoplayError = new Error('Autoplay blocked');
    autoplayError.name = 'NotAllowedError';
    HTMLMediaElement.prototype.play.mockRejectedValueOnce(autoplayError);

    render(
      <VideoGrid
        getRemoteStream={() => ({ id: 'audio-only-stream' })}
        localStream={null}
        onPlaybackBlocked={handlePlaybackBlocked}
        participants={[PARTICIPANTS[1]]}
        peerErrors={{}}
        selfParticipantId="missing-self"
      />,
    );

    await waitFor(() => {
      expect(handlePlaybackBlocked).toHaveBeenCalledOnce();
    });
    expect(document.querySelectorAll('[data-room-media]')).toHaveLength(1);
  });

  it('keeps one media element and one playback for an unchanged remote stream', () => {
    const remoteStream = { id: 'remote-stream' };
    const getRemoteStream = vi.fn(() => remoteStream);
    const handlePlaybackBlocked = vi.fn();
    const gridProperties = {
      getRemoteStream,
      localStream: null,
      onPlaybackBlocked: handlePlaybackBlocked,
      participants: [PARTICIPANTS[1]],
      peerErrors: {},
      selfParticipantId: 'missing-self',
    };
    HTMLMediaElement.prototype.play.mockClear();
    const { rerender } = render(<VideoGrid {...gridProperties} />);
    const initialMediaElement = document.querySelector('[data-room-media]');

    rerender(<VideoGrid {...gridProperties} />);

    expect(document.querySelectorAll('video')).toHaveLength(1);
    expect(document.querySelector('[data-room-media]')).toBe(
      initialMediaElement,
    );
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });

  it('does not report self playback or empty remote tiles as autoplay blocks', async () => {
    const handlePlaybackBlocked = vi.fn();
    const autoplayError = new Error('Autoplay blocked');
    autoplayError.name = 'NotAllowedError';
    HTMLMediaElement.prototype.play.mockRejectedValueOnce(autoplayError);

    render(
      <VideoGrid
        getRemoteStream={() => null}
        localStream={{ id: 'local-stream' }}
        onPlaybackBlocked={handlePlaybackBlocked}
        participants={PARTICIPANTS}
        peerErrors={{}}
        selfParticipantId="self-participant"
      />,
    );

    await waitFor(() => {
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    });
    expect(handlePlaybackBlocked).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-room-media]')).toHaveLength(0);
  });
});
