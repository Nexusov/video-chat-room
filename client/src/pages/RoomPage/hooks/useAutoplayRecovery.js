import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTOPLAY_BLOCKED_ERROR_NAME, ROOM_MEDIA_SELECTOR, ROOM_PAGE_TEXT } from '../constants';

/** Recovers blocked remote playback after an explicit user gesture */
export const useAutoplayRecovery = ({ onError }) => {
    const mountedReference = useRef(true);
    const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const handlePlaybackBlocked = useCallback(() => {
        setIsAutoplayBlocked(true);
    }, []);

    const handleEnableSound = useCallback(async () => {
        const mediaElements = Array.from(document.querySelectorAll(ROOM_MEDIA_SELECTOR));
        const playbackResults = await Promise.allSettled(
            mediaElements.map((mediaElement) => mediaElement.play()),
        );
        const isAutoplayStillBlocked = playbackResults.some(
            ({ status, reason }) =>
                status === 'rejected' && reason?.name === AUTOPLAY_BLOCKED_ERROR_NAME,
        );

        if (!mountedReference.current) {
            return;
        }

        if (isAutoplayStillBlocked) {
            onError(ROOM_PAGE_TEXT.AUTOPLAY_RETRY_FAILED);

            return;
        }

        onError('');
        setIsAutoplayBlocked(false);
    }, [onError]);

    return {
        handleEnableSound,
        handlePlaybackBlocked,
        isAutoplayBlocked,
    };
};

