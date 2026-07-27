/** Applies canonical local media state to the self participant view */
export const getDisplayedParticipants = ({ participants, selfParticipantId, mediaState }) =>
    participants.map((participant) => {
        if (participant.id !== selfParticipantId) {
            return participant;
        }

        return {
            ...participant,
            ...mediaState,
        };
    });

