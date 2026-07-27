import { ROOM_PARTICIPANT_LIMIT } from '../../shared/config';
import { ParticipantListItem } from './ui/ParticipantListItem/ParticipantListItem';
import { getParticipantViewModel } from './utils/getParticipantViewModel';
import styles from './ParticipantsPanel.module.scss';

/** Live participant list with microphone and camera states */
export const ParticipantsPanel = ({ participants, selfParticipantId }) => {
    const participantViewModels = participants.map((participant) =>
        getParticipantViewModel({ participant, selfParticipantId }),
    );
    const participantCountLabel = `${participants.length} участников`;
    const participantLimitLabel = `${participants.length}/${ROOM_PARTICIPANT_LIMIT}`;

    return (
        <section className={styles.panel}>
            <header className={styles.header}>
                <h2>Участники</h2>
                <span aria-label={participantCountLabel}>{participantLimitLabel}</span>
            </header>
            <ul className={styles.list}>
                {participantViewModels.map((participantViewModel) => (
                    <ParticipantListItem
                        key={participantViewModel.id}
                        participantViewModel={participantViewModel}
                    />
                ))}
            </ul>
        </section>
    );
};

