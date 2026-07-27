import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VideoTile } from './VideoTile';

const PARTICIPANT = {
  id: 'remote-participant',
  displayName: 'Борис',
  audioEnabled: true,
  videoEnabled: false,
};

describe('VideoTile media lifecycle', () => {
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

    unmount();

    expect(mediaElement.srcObject).toBeNull();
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
