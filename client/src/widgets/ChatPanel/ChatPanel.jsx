import { CHAT_MESSAGE_MAX_LENGTH } from '../../shared/config';
import { Button } from '../../shared/ui/Button';
import { FormField } from '../../shared/ui/FormField';
import { CHAT_FIELD_ROWS, CHAT_TEXT } from './constants';
import { useChatAutoScroll } from './hooks/useChatAutoScroll';
import { useChatForm } from './hooks/useChatForm';
import { ChatMessage } from './ui/ChatMessage/ChatMessage';
import styles from './ChatPanel.module.scss';

/** Shared room chat with chronological history and controlled sending */
export const ChatPanel = ({ messages, onSendMessage }) => {
    const historyReference = useChatAutoScroll({ messages });
    const {
        handleKeyDown,
        handleMessageChange,
        handleSubmit,
        isSending,
        messageError,
        messageText,
    } = useChatForm({ onSendMessage });
    const submitLabel = isSending ? CHAT_TEXT.SUBMIT_PENDING : CHAT_TEXT.SUBMIT;

    return (
        <section className={styles.panel}>
            <header className={styles.header}>
                <h2>{CHAT_TEXT.TITLE}</h2>
                <span>{CHAT_TEXT.SUBTITLE}</span>
            </header>

            <div
                aria-label="История сообщений"
                aria-live="polite"
                className={styles.history}
                ref={historyReference}
            >
                {!messages.length ? <p className={styles.empty}>{CHAT_TEXT.EMPTY}</p> : null}
                {messages.map((message) => (
                    <ChatMessage key={message.id} message={message} />
                ))}
            </div>

            <form className={styles.form} noValidate onSubmit={handleSubmit}>
                <FormField
                    aria-label={CHAT_TEXT.FIELD_LABEL}
                    className={styles.messageField}
                    error={messageError}
                    id="chat-message"
                    label={CHAT_TEXT.FIELD_LABEL}
                    maxLength={CHAT_MESSAGE_MAX_LENGTH}
                    multiline
                    onChange={handleMessageChange}
                    onKeyDown={handleKeyDown}
                    placeholder={CHAT_TEXT.FIELD_PLACEHOLDER}
                    rows={CHAT_FIELD_ROWS}
                    value={messageText}
                />
                <Button disabled={isSending} type="submit">
                    {submitLabel}
                </Button>
            </form>
        </section>
    );
};

