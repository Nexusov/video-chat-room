import { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { formatLocalTime, validateChatMessage } from '../../shared/utils';
import { Button } from '../../shared/ui/Button';
import { FormField } from '../../shared/ui/FormField';
import styles from './ChatPanel.module.scss';

/** Shared room chat with chronological history and controlled sending. */
export const ChatPanel = ({ messages, onSendMessage }) => {
    const historyReference = useRef(null);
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
                setMessageError('Не удалось отправить сообщение. Повторите попытку.');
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

    return (
        <section className={styles.panel}>
            <header className={styles.header}>
                <h2>Чат</h2>
                <span>История текущей комнаты</span>
            </header>

            <div
                aria-label="История сообщений"
                aria-live="polite"
                className={styles.history}
                ref={historyReference}
            >
                {!messages.length ? <p className={styles.empty}>Сообщений пока нет</p> : null}
                {messages.map((message) => {
                    const isSystemMessage = message.kind === 'system';
                    const messageTime = formatLocalTime({ timestamp: message.createdAt });

                    return (
                        <article
                            className={classNames(styles.message, {
                                [styles.systemMessage]: isSystemMessage,
                            })}
                            key={message.id}
                        >
                            {isSystemMessage ? null : <strong>{message.senderName}</strong>}
                            <p>{message.text}</p>
                            <time dateTime={new Date(message.createdAt).toISOString()}>
                                {messageTime}
                            </time>
                        </article>
                    );
                })}
            </div>

            <form className={styles.form} noValidate onSubmit={handleSubmit}>
                <FormField
                    aria-label="Сообщение"
                    className={styles.messageField}
                    error={messageError}
                    id="chat-message"
                    label="Сообщение"
                    maxLength={1001}
                    multiline
                    onChange={handleMessageChange}
                    onKeyDown={handleKeyDown}
                    placeholder="Напишите сообщение"
                    rows={2}
                    value={messageText}
                />
                <Button disabled={isSending} type="submit">
                    {isSending ? 'Отправка…' : 'Отправить'}
                </Button>
            </form>
        </section>
    );
};

