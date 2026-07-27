import { useNavigate } from 'react-router-dom';
import { usePendingParticipant } from '../../app/model/PendingParticipantContext';
import { DisplayNameForm } from '../../features/participant-name';
import { createRoomId } from '../../shared/utils';
import styles from './HomePage.module.scss';

/** Start page for naming a participant and creating a room */
export const HomePage = () => {
    const navigate = useNavigate();
    const { setPendingParticipant } = usePendingParticipant();

    const handleCreateRoom = (displayName) => {
        const roomId = createRoomId();
        setPendingParticipant({ roomId, displayName });
        navigate(`/room/${roomId}`);
    };

    return (
        <main className={styles.page}>
            <section className={styles.hero}>
                <p className={styles.eyebrow}>Без регистрации и установки</p>
                <h1>Видеовстреча для небольшой команды</h1>
                <p className={styles.description}>
                    Создайте комнату, отправьте ссылку и общайтесь по видео или в общем чате. В
                    одной комнате могут находиться до четырёх человек.
                </p>
            </section>
            <DisplayNameForm
                className={styles.form}
                description="Представьтесь, чтобы остальные участники вас узнали."
                fieldId="display-name"
                footer="Имя и состояние комнаты не сохраняются в браузере."
                onSubmit={handleCreateRoom}
                placeholder="Например, Алекс"
                submitLabel="Создать комнату"
                title="Начать встречу"
                titleAs="h2"
            />
        </main>
    );
};

