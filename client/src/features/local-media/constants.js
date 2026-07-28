import { MEDIA_KIND, MEDIA_WARNING_CODE } from '../../shared/config';

export const AUDIO_CONSTRAINTS = Object.freeze({
  autoGainControl: false,
  noiseSuppression: false,
  echoCancellation: true,
  channelCount: Object.freeze({ ideal: 1 }),
  sampleRate: Object.freeze({ ideal: 48_000 }),
});

export const AUDIO_FALLBACK_CONSTRAINTS = Object.freeze({
  autoGainControl: false,
  echoCancellation: true,
});

export const MEDIA_REQUEST_CONSTRAINTS = Object.freeze({
  [MEDIA_KIND.AUDIO]: Object.freeze({
    audio: AUDIO_CONSTRAINTS,
    video: false,
  }),
  [MEDIA_KIND.VIDEO]: Object.freeze({ audio: false, video: true }),
});

export const AUDIO_FALLBACK_REQUEST_CONSTRAINTS = Object.freeze({
  audio: AUDIO_FALLBACK_CONSTRAINTS,
  video: false,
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
