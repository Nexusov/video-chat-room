import { MEDIA_KIND, MEDIA_WARNING_CODE } from '../../shared/config';

export const MEDIA_REQUEST_CONSTRAINTS = Object.freeze({
  [MEDIA_KIND.AUDIO]: { audio: true, video: false },
  [MEDIA_KIND.VIDEO]: { audio: false, video: true },
});

export const UNAVAILABLE_WARNING = Object.freeze({
  [MEDIA_KIND.AUDIO]: {
    code: MEDIA_WARNING_CODE.AUDIO_UNAVAILABLE,
    kind: MEDIA_KIND.AUDIO,
    message: 'Микрофон недоступен. Вы можете войти без звука.',
  },
  [MEDIA_KIND.VIDEO]: {
    code: MEDIA_WARNING_CODE.VIDEO_UNAVAILABLE,
    kind: MEDIA_KIND.VIDEO,
    message: 'Камера недоступна. Вы можете войти без видео.',
  },
});

export const ENDED_WARNING = Object.freeze({
  [MEDIA_KIND.AUDIO]: {
    code: MEDIA_WARNING_CODE.AUDIO_ENDED,
    kind: MEDIA_KIND.AUDIO,
    message: 'Микрофон отключён. Проверьте устройство в настройках браузера.',
  },
  [MEDIA_KIND.VIDEO]: {
    code: MEDIA_WARNING_CODE.VIDEO_ENDED,
    kind: MEDIA_KIND.VIDEO,
    message: 'Камера отключена. Проверьте устройство в настройках браузера.',
  },
});
