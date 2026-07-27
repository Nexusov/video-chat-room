import {
  MEDIA_KIND,
  MEDIA_WARNING_CODE,
} from '../../shared/config/constants';

const MEDIA_REQUEST_CONSTRAINTS = Object.freeze({
  [MEDIA_KIND.AUDIO]: { audio: true, video: false },
  [MEDIA_KIND.VIDEO]: { audio: false, video: true },
});

const UNAVAILABLE_WARNING = Object.freeze({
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

const ENDED_WARNING = Object.freeze({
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

/** Creates the local media lifecycle service for one room-session attempt. */
export const createLocalMediaManager = ({
  mediaDevices = globalThis.navigator?.mediaDevices,
  MediaStreamConstructor = globalThis.MediaStream,
  onStateChange = () => {},
  onWarningsChange = () => {},
  onTrackEnded = () => {},
  onError = (error) => console.error('Local media lifecycle error', error),
} = {}) => {
  const localStream = new MediaStreamConstructor();
  const tracks = new Map();
  const warnings = new Map();
  const acquisitionPromises = new Map();
  let disposed = false;

  /** Returns the actual state derived from currently owned live tracks. */
  const getState = () => {
    const audioTrack = tracks.get(MEDIA_KIND.AUDIO);
    const videoTrack = tracks.get(MEDIA_KIND.VIDEO);

    return {
      audioEnabled: Boolean(audioTrack && audioTrack.readyState !== 'ended' && audioTrack.enabled),
      videoEnabled: Boolean(videoTrack && videoTrack.readyState !== 'ended'),
    };
  };

  /** Returns the current warning list in stable media-kind order. */
  const getWarnings = () => [
    warnings.get(MEDIA_KIND.AUDIO),
    warnings.get(MEDIA_KIND.VIDEO),
  ].filter(Boolean);

  /** Publishes a fresh snapshot without exposing mutable service maps. */
  const publishState = () => {
    if (disposed) {
      return;
    }

    onStateChange(getState());
    onWarningsChange(getWarnings());
  };

  /** Removes and stops tracks returned by a request that is no longer usable. */
  const discardStream = (stream) => {
    stream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
  };

  /** Removes an owned track and optionally records a device-ended warning. */
  const releaseTrack = ({ kind, warning = null }) => {
    const track = tracks.get(kind);

    if (!track) {
      return null;
    }

    track.onended = null;
    tracks.delete(kind);
    localStream.removeTrack(track);

    if (track.readyState !== 'ended') {
      track.stop();
    }

    if (warning) {
      warnings.set(kind, warning);
    }

    publishState();

    return track;
  };

  /** Handles a physical device ending without duplicating intentional stop work. */
  const handleTrackEnded = ({ kind, endedTrack }) => {
    const isCurrentTrack = tracks.get(kind) === endedTrack;

    if (disposed || !isCurrentTrack) {
      return;
    }

    tracks.delete(kind);
    localStream.removeTrack(endedTrack);
    warnings.set(kind, ENDED_WARNING[kind]);
    publishState();
    Promise.resolve(onTrackEnded({ kind, track: endedTrack })).catch(onError);
  };

  /** Attaches one acquired track and guards its device-ended lifecycle. */
  const attachTrack = ({ kind, track }) => {
    const previousTrack = tracks.get(kind);

    if (previousTrack && previousTrack !== track) {
      releaseTrack({ kind });
    }

    tracks.set(kind, track);
    localStream.addTrack(track);
    warnings.delete(kind);
    track.onended = () => handleTrackEnded({ kind, endedTrack: track });
    publishState();

    return track;
  };

  /** Requests one media kind independently so a second device failure cannot block joining. */
  const acquireTrack = async (kind) => {
    const existingTrack = tracks.get(kind);

    if (disposed) {
      return null;
    }

    if (existingTrack && existingTrack.readyState !== 'ended') {
      return existingTrack;
    }

    if (acquisitionPromises.has(kind)) {
      return acquisitionPromises.get(kind);
    }

    const acquisitionPromise = (async () => {
      try {
        if (typeof mediaDevices?.getUserMedia !== 'function') {
          throw new Error('Media devices API is unavailable');
        }

        const acquiredStream = await mediaDevices.getUserMedia(MEDIA_REQUEST_CONSTRAINTS[kind]);
        const acquiredTracks = kind === MEDIA_KIND.AUDIO
          ? acquiredStream.getAudioTracks()
          : acquiredStream.getVideoTracks();
        const [track] = acquiredTracks;
        const unusedTracks = acquiredStream.getTracks().filter((currentTrack) => currentTrack !== track);

        unusedTracks.forEach((unusedTrack) => unusedTrack.stop());

        if (!track || disposed) {
          discardStream(acquiredStream);

          if (!disposed) {
            warnings.set(kind, UNAVAILABLE_WARNING[kind]);
            publishState();
          }

          return null;
        }

        return attachTrack({ kind, track });
      } catch {
        if (!disposed) {
          warnings.set(kind, UNAVAILABLE_WARNING[kind]);
          publishState();
        }

        return null;
      } finally {
        acquisitionPromises.delete(kind);
      }
    })();

    acquisitionPromises.set(kind, acquisitionPromise);

    return acquisitionPromise;
  };

  /** Acquires microphone and camera independently and returns the actual result. */
  const initialize = async () => {
    await Promise.all([
      acquireTrack(MEDIA_KIND.AUDIO),
      acquireTrack(MEDIA_KIND.VIDEO),
    ]);

    return {
      stream: localStream,
      state: getState(),
      warnings: getWarnings(),
    };
  };

  /** Toggles microphone transmission or retries acquiring a missing microphone. */
  const toggleAudio = async () => {
    const currentTrack = tracks.get(MEDIA_KIND.AUDIO);

    if (!currentTrack || currentTrack.readyState === 'ended') {
      return acquireTrack(MEDIA_KIND.AUDIO);
    }

    currentTrack.enabled = !currentTrack.enabled;
    publishState();

    return currentTrack;
  };

  /** Stops an active camera or reacquires it without retaining the physical device. */
  const toggleVideo = async () => {
    const currentTrack = tracks.get(MEDIA_KIND.VIDEO);

    if (currentTrack && currentTrack.readyState !== 'ended') {
      releaseTrack({ kind: MEDIA_KIND.VIDEO });

      return null;
    }

    return acquireTrack(MEDIA_KIND.VIDEO);
  };

  /** Stops every owned track exactly once and prevents late acquisition from leaking. */
  const stop = () => {
    if (disposed) {
      return;
    }

    disposed = true;
    [MEDIA_KIND.AUDIO, MEDIA_KIND.VIDEO].forEach((kind) => {
      releaseTrack({ kind });
    });
    warnings.clear();
  };

  return {
    acquireTrack,
    getState,
    getStream: () => localStream,
    getTrack: (kind) => tracks.get(kind) ?? null,
    getWarnings,
    initialize,
    stop,
    toggleAudio,
    toggleVideo,
  };
};
