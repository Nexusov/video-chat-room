import styles from './ParticipantListItem.module.scss';

/** Displays one participant and their current media availability */
export const ParticipantListItem = ({ participantViewModel }) => {
    const { avatarLetter, participantLabel, microphone, camera } = participantViewModel;
    const microphoneClassName = microphone.enabled ? styles.enabled : styles.disabled;
    const cameraClassName = camera.enabled ? styles.enabled : styles.disabled;

    return (
        <li className={styles.participant}>
            <span aria-hidden="true" className={styles.avatar}>
                {avatarLetter}
            </span>
            <span className={styles.name}>{participantLabel}</span>
            <span className={styles.media}>
                <span className={microphoneClassName} title={microphone.title}>
                    {microphone.label}
                </span>
                <span className={cameraClassName} title={camera.title}>
                    {camera.label}
                </span>
            </span>
        </li>
    );
};

