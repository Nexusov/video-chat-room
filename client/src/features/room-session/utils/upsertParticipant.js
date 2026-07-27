/** Upserts one canonical participant without changing unrelated entries */
export const upsertParticipant = ({ participants, participant }) => {
    const participantIndex = participants.findIndex(({ id }) => id === participant.id);

    if (participantIndex < 0) {
        return [...participants, participant];
    }

    return participants.map((currentParticipant) =>
        currentParticipant.id === participant.id ? participant : currentParticipant,
    );
};

