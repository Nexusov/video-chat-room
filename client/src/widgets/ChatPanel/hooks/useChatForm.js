import { useEffect, useRef, useState } from 'react';
import { validateChatMessage } from '../../../shared/utils';
import { CHAT_TEXT } from '../constants';

/** Manages chat validation and the asynchronous send lifecycle */
export const useChatForm = ({ onSendMessage }) => {
    const mountedReference = useRef(true);
    const [messageText, setMessageText] = useState('');
    const [messageError, setMessageError] = useState('');
    const [isSending, setIsSending] = useState(false);

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const handleMessageChange = (event) => {
        setMessageText(event.target.value);
        setMessageError('');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();

        const validationResult = validateChatMessage(messageText);

        if (!validationResult.isValid) {
            setMessageError(validationResult.error);

            return;
        }

        setIsSending(true);
        let sendResult;

        try {
            sendResult = await onSendMessage(validationResult.value);
        } catch {
            if (mountedReference.current) {
                setIsSending(false);
                setMessageError(CHAT_TEXT.SEND_FAILED);
            }

            return;
        }

        if (!mountedReference.current) {
            return;
        }

        setIsSending(false);

        if (!sendResult.ok) {
            setMessageError(sendResult.error.message);

            return;
        }

        setMessageText('');
    };

    const handleKeyDown = (event) => {
        const shouldSendMessage = event.key === 'Enter' && !event.shiftKey;

        if (!shouldSendMessage) {
            return;
        }

        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
    };

    return {
        handleKeyDown,
        handleMessageChange,
        handleSubmit,
        isSending,
        messageError,
        messageText,
    };
};

