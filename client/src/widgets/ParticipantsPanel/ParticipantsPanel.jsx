import styles from './ParticipantsPanel.module.scss';

/** Live participant list with microphone and camera states. */
export const ParticipantsPanel = ({ participants, selfParticipantId }) => (
  <section className={styles.panel}>
    <header className={styles.header}>
      <h2>Участники</h2>
      <span aria-label={`${participants.length} участников`}>
        {participants.length}/4
      </span>
    </header>
    <ul className={styles.list}>
      {participants.map(
        ({ id, displayName, audioEnabled, videoEnabled }) => {
          const participantLabel =
            id === selfParticipantId ? `${displayName} (Вы)` : displayName;
          const microphoneLabel = audioEnabled
            ? 'Микрофон включён'
            : 'Микрофон выключен';
          const cameraLabel = videoEnabled
            ? 'Камера включена'
            : 'Камера выключена';

          return (
            <li className={styles.participant} key={id}>
              <span className={styles.avatar} aria-hidden="true">
                {displayName.slice(0, 1).toLocaleUpperCase('ru-RU')}
              </span>
              <span className={styles.name}>{participantLabel}</span>
              <span className={styles.media}>
                <span
                  className={audioEnabled ? styles.enabled : styles.disabled}
                  title={microphoneLabel}
                >
                  {audioEnabled ? 'Микрофон' : 'Без микрофона'}
                </span>
                <span
                  className={videoEnabled ? styles.enabled : styles.disabled}
                  title={cameraLabel}
                >
                  {videoEnabled ? 'Камера' : 'Без камеры'}
                </span>
              </span>
            </li>
          );
        },
      )}
    </ul>
  </section>
);
