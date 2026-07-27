export const SocketEvents = Object.freeze({
  CONNECTION: 'connection',
  DISCONNECT: 'disconnect',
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

export const SocketErrorCodes = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  ALREADY_JOINED: 'ALREADY_JOINED',
  NOT_JOINED: 'NOT_JOINED',
  ROOM_FULL: 'ROOM_FULL',
  TARGET_NOT_FOUND: 'TARGET_NOT_FOUND',
  CROSS_ROOM_SIGNALING: 'CROSS_ROOM_SIGNALING',
  UNSUPPORTED_SIGNAL: 'UNSUPPORTED_SIGNAL',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});

export const SocketErrorMessages = Object.freeze({
  [SocketErrorCodes.VALIDATION_ERROR]: 'Переданы некорректные данные',
  [SocketErrorCodes.ALREADY_JOINED]: 'Это соединение уже находится в комнате',
  [SocketErrorCodes.NOT_JOINED]: 'Сначала войдите в комнату',
  [SocketErrorCodes.ROOM_FULL]: 'Комната заполнена',
  [SocketErrorCodes.TARGET_NOT_FOUND]: 'Участник не найден или уже вышел',
  [SocketErrorCodes.CROSS_ROOM_SIGNALING]:
    'Нельзя передавать WebRTC-сигнал между комнатами',
  [SocketErrorCodes.UNSUPPORTED_SIGNAL]: 'Неподдерживаемый тип WebRTC-сигнала',
  [SocketErrorCodes.INTERNAL_ERROR]: 'Внутренняя ошибка сервера',
});
