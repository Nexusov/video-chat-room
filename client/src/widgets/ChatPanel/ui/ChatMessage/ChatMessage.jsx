import cn from 'classnames';
import { formatLocalTime } from '../../../../shared/utils';
import styles from './ChatMessage.module.scss';

const SYSTEM_MESSAGE_KIND = 'system';

/** Renders one normalized user or system chat message */
export const ChatMessage = ({ message }) => {
    const { kind, senderName, text, createdAt } = message;
    const isSystemMessage = kind === SYSTEM_MESSAGE_KIND;
    const messageTime = formatLocalTime({ timestamp: createdAt });
    const machineReadableTime = new Date(createdAt).toISOString();
    const messageClassName = cn(styles.message, {
        [styles.systemMessage]: isSystemMessage,
    });

    return (
        <article className={messageClassName}>
            {isSystemMessage ? null : <strong>{senderName}</strong>}
            <p>{text}</p>
            <time dateTime={machineReadableTime}>{messageTime}</time>
        </article>
    );
};

