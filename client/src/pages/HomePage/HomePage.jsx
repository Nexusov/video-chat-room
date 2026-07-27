import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePendingParticipant } from '../../app/model/PendingParticipantContext';
import { createRoomId, validateDisplayName } from '../../shared/utils';
import { Button } from '../../shared/ui/Button';
import { FormField } from '../../shared/ui/FormField';
import styles from './HomePage.module.scss';

/** Start page for naming a participant and creating a room. */
export const HomePage = () => {
    const navigate = useNavigate();
    const { setPendingParticipant } = usePendingParticipant();
    const [displayName, setDisplayName] = useState('');
    const [nameError, setNameError] = useState('');

    const handleNameChange = (event) => {
        setDisplayName(event.target.value);
        setNameError('');
    };

    const handleSubmit = (event) => {
        event.preventDefault();

        const validationResult = validateDisplayName(displayName);

        if (!validationResult.isValid) {
            setNameError(validationResult.error);

            return;
        }

        const roomId = createRoomId();
        setPendingParticipant({
            roomId,
            displayName: validationResult.value,
        });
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
            <form className={styles.form} noValidate onSubmit={handleSubmit}>
                <div className={styles.formHeading}>
                    <h2>Начать встречу</h2>
                    <p>Представьтесь, чтобы остальные участники вас узнали.</p>
                </div>
                <FormField
                    autoComplete="off"
                    autoFocus
                    error={nameError}
                    id="display-name"
                    label="Ваше имя"
                    maxLength={31}
                    onChange={handleNameChange}
                    placeholder="Например, Алекс"
                    value={displayName}
                />
                <Button type="submit">Создать комнату</Button>
                <p className={styles.privacy}>Имя и состояние комнаты не сохраняются в браузере.</p>
            </form>
        </main>
    );
};

