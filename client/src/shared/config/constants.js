export const DISPLAY_NAME_MAX_LENGTH = 30;
export const CHAT_MESSAGE_MAX_LENGTH = 1_000;
export const ROOM_ID_MAX_LENGTH = 64;
export const SOCKET_ACK_TIMEOUT_MILLISECONDS = 8_000;
export const SOCKET_CONNECTION_TIMEOUT_MILLISECONDS = 8_000;

export const RTC_CONFIGURATION = Object.freeze({
  iceServers: [
    {
      urls: 'stun:stun.l.google.com:19302',
    },
  ],
});

export const MEDIA_KIND = Object.freeze({
  AUDIO: 'audio',
  VIDEO: 'video',
});

export const MEDIA_WARNING_CODE = Object.freeze({
  AUDIO_UNAVAILABLE: 'AUDIO_UNAVAILABLE',
  VIDEO_UNAVAILABLE: 'VIDEO_UNAVAILABLE',
  AUDIO_ENDED: 'AUDIO_ENDED',
  VIDEO_ENDED: 'VIDEO_ENDED',
});

export const ROOM_SESSION_STATUS = Object.freeze({
  IDLE: 'idle',
  JOINING: 'joining',
  ACTIVE: 'active',
  ROOM_FULL: 'room-full',
  UNSUPPORTED: 'unsupported',
  SERVER_UNAVAILABLE: 'server-unavailable',
  CONNECTION_LOST: 'connection-lost',
  LEAVING: 'leaving',
  LEFT: 'left',
});

export const CLIENT_ERROR_CODE = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_STATE: 'INVALID_STATE',
  ROOM_FULL: 'ROOM_FULL',
  UNSUPPORTED: 'UNSUPPORTED',
  SERVER_UNAVAILABLE: 'SERVER_UNAVAILABLE',
  CONNECTION_LOST: 'CONNECTION_LOST',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});
