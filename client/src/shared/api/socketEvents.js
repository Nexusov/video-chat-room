export const SOCKET_EVENTS = Object.freeze({
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_PARTICIPANT_JOINED: 'room:participant-joined',
  ROOM_PARTICIPANT_LEFT: 'room:participant-left',
  PARTICIPANT_MEDIA_UPDATE: 'participant:media-update',
  PARTICIPANT_MEDIA_UPDATED: 'participant:media-updated',
  CHAT_SEND: 'chat:send',
  CHAT_MESSAGE: 'chat:message',
  WEBRTC_OFFER: 'webrtc:offer',
  WEBRTC_ANSWER: 'webrtc:answer',
  WEBRTC_ICE_CANDIDATE: 'webrtc:ice-candidate',
});
