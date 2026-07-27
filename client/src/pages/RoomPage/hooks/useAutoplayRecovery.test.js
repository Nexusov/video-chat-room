import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ROOM_PAGE_TEXT } from '../constants';
import { useAutoplayRecovery } from './useAutoplayRecovery';

/** Adds a remote media element targeted by autoplay recovery */
const appendRoomMedia = () => {
    const mediaElement = document.createElement('video');
    mediaElement.setAttribute('data-room-media', '');
    document.body.append(mediaElement);

    return mediaElement;
};

describe('useAutoplayRecovery', () => {
    it('clears the blocked state after successful playback from a user action', async () => {
        const onError = vi.fn();
        const mediaElement = appendRoomMedia();
        HTMLMediaElement.prototype.play.mockResolvedValueOnce();
        const { result } = renderHook(() => useAutoplayRecovery({ onError }));

        act(() => {
            result.current.handlePlaybackBlocked();
        });
        expect(result.current.isAutoplayBlocked).toBe(true);

        await act(async () => {
            await result.current.handleEnableSound();
        });

        expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
        expect(result.current.isAutoplayBlocked).toBe(false);
        expect(onError).toHaveBeenCalledWith('');
        mediaElement.remove();
    });

    it('keeps the blocked state when the browser rejects playback again', async () => {
        const onError = vi.fn();
        const mediaElement = appendRoomMedia();
        const autoplayError = new Error('Autoplay blocked');
        autoplayError.name = 'NotAllowedError';
        HTMLMediaElement.prototype.play.mockRejectedValueOnce(autoplayError);
        const { result } = renderHook(() => useAutoplayRecovery({ onError }));

        act(() => {
            result.current.handlePlaybackBlocked();
        });
        await act(async () => {
            await result.current.handleEnableSound();
        });

        expect(result.current.isAutoplayBlocked).toBe(true);
        expect(onError).toHaveBeenCalledWith(ROOM_PAGE_TEXT.AUTOPLAY_RETRY_FAILED);
        mediaElement.remove();
    });
});

