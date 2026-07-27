/** Builds ordered video tile data with the local participant first */
export const createVideoTiles = ({
    participants,
    selfParticipantId,
    localStream,
    getRemoteStream,
    peerErrors,
}) => {
    const selfParticipant = participants.find(({ id }) => id === selfParticipantId);
    const remoteParticipants = participants.filter(({ id }) => id !== selfParticipantId);
    const orderedParticipants = selfParticipant
        ? [selfParticipant, ...remoteParticipants]
        : remoteParticipants;

    return orderedParticipants.map((participant) => {
        const isSelf = participant.id === selfParticipantId;
        const stream = isSelf ? localStream : getRemoteStream(participant.id) || null;

        return {
            participant,
            isSelf,
            stream,
            peerError: peerErrors[participant.id] || '',
        };
    });
};

