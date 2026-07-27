import { useState } from 'react';
import { validateDisplayName } from '../../../../shared/utils';
import { Button } from '../../../../shared/ui/Button';
import { FormField } from '../../../../shared/ui/FormField';
import styles from './NameGate.module.scss';

/** Requests a display name before joining a room opened by direct URL. */
export const NameGate = ({ onJoin }) => {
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

        onJoin(validationResult.value);
    };

    return (
        <main className={styles.page}>
            <form className={styles.card} noValidate onSubmit={handleSubmit}>
                <div className={styles.heading}>
                    <p className={styles.eyebrow}>Вход по приглашению</p>
                    <h1>Как вас представить?</h1>
                    <p>Укажите имя, которое увидят участники комнаты.</p>
                </div>
                <FormField
                    autoComplete="off"
                    autoFocus
                    error={nameError}
                    id="room-display-name"
                    label="Ваше имя"
                    maxLength={31}
                    onChange={handleNameChange}
                    placeholder="Например, Мария"
                    value={displayName}
                />
                <Button type="submit">Войти</Button>
            </form>
        </main>
    );
};

