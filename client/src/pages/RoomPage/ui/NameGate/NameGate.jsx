import { DisplayNameForm } from '../../../../features/participant-name';
import styles from './NameGate.module.scss';

/** Requests a display name before joining a room opened by direct URL */
export const NameGate = ({ onJoin }) => {
    return (
        <main className={styles.page}>
            <DisplayNameForm
                className={styles.card}
                description="Укажите имя, которое увидят участники комнаты."
                eyebrow="Вход по приглашению"
                fieldId="room-display-name"
                onSubmit={onJoin}
                placeholder="Например, Мария"
                submitLabel="Войти"
                title="Как вас представить?"
            />
        </main>
    );
};

