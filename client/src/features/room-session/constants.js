export const INITIAL_MEDIA_STATE = Object.freeze({
  audioEnabled: false,
  videoEnabled: false,
});

export const ROOM_SESSION_TEXT = Object.freeze({
  REQUEST_FAILED: 'Не удалось выполнить запрос.',
  REQUEST_TIMEOUT: 'Сервер не ответил вовремя.',
  SERVER_UNAVAILABLE:
    'Сервер недоступен. Проверьте подключение и повторите попытку.',
  MEDIA_ACTIVE_ONLY: 'Медиа можно изменить только в активной комнате.',
  PEER_CONNECTION_FAILED: 'Не удалось установить медиасоединение с участником.',
  CONNECTION_LOST: 'Соединение с сервером потеряно. Войдите в комнату заново.',
  CONNECTION_LOST_DURING_JOIN:
    'Соединение с сервером прервано во время входа. Повторите попытку.',
  JOIN_ALREADY_ACTIVE: 'Подключение уже выполняется или комната активна.',
  JOIN_CANCELLED: 'Попытка входа отменена.',
  WEBRTC_UNSUPPORTED: 'WebRTC не поддерживается этим браузером.',
  JOIN_FAILED: 'Не удалось войти в комнату. Повторите попытку.',
  SESSION_ENDED: 'Сеанс комнаты уже завершён.',
  CHAT_ACTIVE_ONLY: 'Сообщение можно отправить только в активной комнате.',
});
