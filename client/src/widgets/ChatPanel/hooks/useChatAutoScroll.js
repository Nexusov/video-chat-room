import { useEffect, useRef } from 'react';

/** Keeps the room chat scrolled to its newest message */
export const useChatAutoScroll = ({ messages }) => {
    const historyReference = useRef(null);

    useEffect(() => {
        const historyElement = historyReference.current;

        if (!historyElement) {
            return;
        }

        historyElement.scrollTo({
            top: historyElement.scrollHeight,
            behavior: 'smooth',
        });
    }, [messages]);

    return historyReference;
};

