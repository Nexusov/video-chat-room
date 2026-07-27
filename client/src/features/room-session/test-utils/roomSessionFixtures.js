export const SUCCESSFUL_JOIN_RESPONSE = {
  ok: true,
  data: {
    selfParticipantId: 'self',
    existingParticipants: [
      {
        id: 'remote',
        displayName: 'Борис',
        audioEnabled: true,
        videoEnabled: true,
      },
    ],
    participants: [
      {
        id: 'self',
        displayName: 'Анна',
        audioEnabled: true,
        videoEnabled: true,
      },
      {
        id: 'remote',
        displayName: 'Борис',
        audioEnabled: true,
        videoEnabled: true,
      },
    ],
    messages: [],
  },
};
