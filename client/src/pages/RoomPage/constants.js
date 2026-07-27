import { ROOM_SESSION_STATUS } from '../../shared/config';

export const DEFAULT_MEDIA_STATE = Object.freeze({
  audioEnabled: false,
  videoEnabled: false,
});

export const EMPTY_PEER_ERRORS = Object.freeze({});
export const ROOM_MEDIA_SELECTOR = '[data-room-media]';
export const AUTOPLAY_BLOCKED_ERROR_NAME = 'NotAllowedError';

export const ROOM_PAGE_TEXT = Object.freeze({
  AUTOPLAY_NOTICE:
    'Браузер заблокировал автозапуск звука. Нажмите «Включить звук».',
  AUTOPLAY_RETRY_FAILED:
    'Браузер по-прежнему блокирует воспроизведение. Проверьте настройки сайта.',
});

export const ROOM_STATUS_ACTION = Object.freeze({
  RETRY: 'retry',
  HOME: 'home',
});

export const ROOM_STATUS_CONFIG = Object.freeze({
  [ROOM_SESSION_STATUS.IDLE]: {
    title: 'Подключение…',
    description: 'Запрашиваем доступ к устройствам и подключаемся к комнате.',
  },
  [ROOM_SESSION_STATUS.JOINING]: {
    title: 'Подключение…',
    description: 'Запрашиваем доступ к устройствам и подключаемся к комнате.',
  },
  [ROOM_SESSION_STATUS.ROOM_FULL]: {
    title: 'Комната заполнена',
    description: 'В комнате уже находятся четыре участника.',
    actionLabel: 'Повторить вход',
    action: ROOM_STATUS_ACTION.RETRY,
    useSessionError: true,
  },
  [ROOM_SESSION_STATUS.UNSUPPORTED]: {
    title: 'WebRTC не поддерживается',
    description:
      'Откройте ссылку в актуальной версии Chrome, Firefox или Edge.',
    actionLabel: 'На главную',
    action: ROOM_STATUS_ACTION.HOME,
  },
  [ROOM_SESSION_STATUS.SERVER_UNAVAILABLE]: {
    title: 'Не удалось подключиться к серверу',
    description: 'Сигнальный сервер сейчас недоступен.',
    actionLabel: 'Повторить подключение',
    action: ROOM_STATUS_ACTION.RETRY,
    useSessionError: true,
  },
  [ROOM_SESSION_STATUS.CONNECTION_LOST]: {
    title: 'Соединение прервано',
    description:
      'Соединение с комнатой завершено. Автоматическое переподключение отключено.',
    actionLabel: 'Войти снова',
    action: ROOM_STATUS_ACTION.RETRY,
  },
  [ROOM_SESSION_STATUS.LEAVING]: {
    title: 'Выходим из комнаты…',
    description: 'Останавливаем устройства и закрываем соединения.',
  },
  [ROOM_SESSION_STATUS.LEFT]: {
    title: 'Вы вышли из комнаты',
    description: 'Камера, микрофон и соединения этой вкладки остановлены.',
    actionLabel: 'На главную',
    action: ROOM_STATUS_ACTION.HOME,
  },
});
