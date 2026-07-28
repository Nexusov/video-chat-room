import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoTile } from './VideoTile';
import { useSpeakingDetection } from './hooks/useSpeakingDetection';
import styles from './VideoTile.module.scss';

vi.mock('./hooks/useSpeakingDetection', () => ({
  useSpeakingDetection: vi.fn(),
}));

const PARTICIPANT = {
  id: 'remote-participant',
  displayName: 'Борис',
  audioEnabled: true,
  videoEnabled: false,
};

describe('VideoTile media lifecycle', () => {
  beforeEach(() => {
    useSpeakingDetection.mockReturnValue(false);
  });

  it('highlights the tile only while the participant is speaking', () => {
    useSpeakingDetection.mockReturnValue(true);
    const { container } = render(
      <VideoTile onPlaybackBlocked={vi.fn()} participant={PARTICIPANT} />,
    );

    const videoTile = container.querySelector('article');

    expect(videoTile).toHaveClass(styles.speaking);
    expect(useSpeakingDetection).toHaveBeenCalledWith({
      stream: null,
      audioEnabled: true,
    });
  });

  it('uses Lucide icons for the camera placeholder and muted badge', () => {
    render(
      <VideoTile
        onPlaybackBlocked={vi.fn()}
        participant={{ ...PARTICIPANT, audioEnabled: false }}
      />,
    );

    const cameraPlaceholder =
      screen.getByText('Камера выключена').parentElement;
    const mutedBadge = screen.getByLabelText('Микрофон выключен');

    expect(
      cameraPlaceholder.querySelector('.lucide-user-round'),
    ).toBeInTheDocument();
    expect(mutedBadge.querySelector('.lucide-mic-off')).toBeInTheDocument();
  });

  it('shows an active remote video track despite a stale disabled flag', () => {
    const stream = {
      getVideoTracks: () => [
        { id: 'remote-video', muted: false, readyState: 'live' },
      ],
    };

    render(
      <VideoTile
        onPlaybackBlocked={vi.fn()}
        participant={PARTICIPANT}
        stream={stream}
      />,
    );

    expect(screen.queryByText('Камера выключена')).not.toBeInTheDocument();
  });

  it.each([
    { muted: true, readyState: 'live' },
    { muted: false, readyState: 'ended' },
  ])(
    'shows the placeholder for an unavailable remote track: %o',
    ({ muted, readyState }) => {
      const stream = {
        getVideoTracks: () => [{ id: 'remote-video', muted, readyState }],
      };

      render(
        <VideoTile
          onPlaybackBlocked={vi.fn()}
          participant={{ ...PARTICIPANT, videoEnabled: true }}
          stream={stream}
        />,
      );

      expect(screen.getByText('Камера выключена')).toBeVisible();
    },
  );

  it('attaches an audio-only remote stream and clears it on unmount', () => {
    const stream = { id: 'audio-only-stream' };
    const { unmount } = render(
      <VideoTile
        onPlaybackBlocked={vi.fn()}
        participant={PARTICIPANT}
        stream={stream}
      />,
    );
    const mediaElement = screen.getByLabelText('Медиапоток участника Борис');

    expect(mediaElement.srcObject).toBe(stream);
    expect(mediaElement).toHaveAttribute('data-room-media');
    expect(mediaElement.muted).toBe(false);
    expect(mediaElement.volume).toBe(1);

    unmount();

    expect(mediaElement.srcObject).toBeNull();
  });

  it('always mutes the local preview', () => {
    render(
      <VideoTile
        isSelf
        onPlaybackBlocked={vi.fn()}
        participant={{ ...PARTICIPANT, displayName: 'Anna' }}
        stream={{ id: 'local-stream' }}
      />,
    );

    expect(document.querySelector('video')).toHaveProperty('muted', true);
  });

  it('ignores a blocked playback result after cleanup', async () => {
    const handlePlaybackBlocked = vi.fn();
    let rejectPlayback;
    HTMLMediaElement.prototype.play.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        rejectPlayback = reject;
      }),
    );
    const { unmount } = render(
      <VideoTile
        onPlaybackBlocked={handlePlaybackBlocked}
        participant={PARTICIPANT}
        stream={{ id: 'remote-stream' }}
      />,
    );
    unmount();

    const autoplayError = new Error('Autoplay blocked');
    autoplayError.name = 'NotAllowedError';
    rejectPlayback(autoplayError);
    await Promise.resolve();

    expect(handlePlaybackBlocked).not.toHaveBeenCalled();
  });
});
