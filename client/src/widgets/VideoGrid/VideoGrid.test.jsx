import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VideoGrid } from './VideoGrid';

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

describe('VideoGrid', () => {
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

        expect(screen.getByText('Анна (Вы)')).toBeVisible();
        expect(screen.getByText('Борис')).toBeVisible();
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
            screen.getByText('Не удалось установить медиасоединение с этим участником'),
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

