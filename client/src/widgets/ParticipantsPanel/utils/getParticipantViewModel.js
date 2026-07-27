const PARTICIPANT_TEXT = Object.freeze({
  SELF_SUFFIX: ' (Вы)',
  MICROPHONE_ENABLED: 'Микрофон включён',
  MICROPHONE_DISABLED: 'Микрофон выключен',
  CAMERA_ENABLED: 'Камера включена',
  CAMERA_DISABLED: 'Камера выключена',
});

/** Builds display-only values for one participant list item */
export const getParticipantViewModel = ({ participant, selfParticipantId }) => {
  const { id, displayName, audioEnabled, videoEnabled } = participant;
  const isSelf = id === selfParticipantId;

  return {
    id,
    avatarLetter: Array.from(displayName)[0].toLocaleUpperCase('ru-RU'),
    participantLabel: isSelf
      ? `${displayName}${PARTICIPANT_TEXT.SELF_SUFFIX}`
      : displayName,
    microphone: {
      enabled: audioEnabled,
      title: audioEnabled
        ? PARTICIPANT_TEXT.MICROPHONE_ENABLED
        : PARTICIPANT_TEXT.MICROPHONE_DISABLED,
    },
    camera: {
      enabled: videoEnabled,
      title: videoEnabled
        ? PARTICIPANT_TEXT.CAMERA_ENABLED
        : PARTICIPANT_TEXT.CAMERA_DISABLED,
    },
  };
};
