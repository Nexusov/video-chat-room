import { useEffect, useRef } from 'react';
import { AUTOPLAY_BLOCKED_ERROR_NAME } from '../constants';

/** Binds a stream to a video element and reports blocked remote playback */
export const useVideoStream = ({ stream, isSelf, onPlaybackBlocked }) => {
    const videoReference = useRef(null);
    const hasMediaStream = Boolean(stream);

    useEffect(() => {
        const videoElement = videoReference.current;

        if (!videoElement) {
            return;
        }

        videoElement.srcObject = hasMediaStream ? stream : null;

        if (!hasMediaStream) {
            return;
        }

        let effectActive = true;
        videoElement.play().catch((error) => {
            const isAutoplayBlocked = error?.name === AUTOPLAY_BLOCKED_ERROR_NAME;

            if (effectActive && !isSelf && isAutoplayBlocked) {
                onPlaybackBlocked();
            }
        });

        return () => {
            effectActive = false;
            videoElement.srcObject = null;
        };
    }, [hasMediaStream, isSelf, onPlaybackBlocked, stream]);

    return videoReference;
};

