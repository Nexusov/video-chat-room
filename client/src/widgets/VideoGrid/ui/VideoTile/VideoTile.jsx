import { useEffect, useRef } from 'react';
import classNames from 'classnames';
import styles from './VideoTile.module.scss';

const AUTOPLAY_BLOCKED_ERROR_NAME = 'NotAllowedError';

/** Connects a media stream to one participant video tile. */
export const VideoTile = ({
  participant,
  stream = null,
  isSelf = false,
  peerError = '',
  onPlaybackBlocked,
}) => {
  const videoReference = useRef(null);
  const { displayName, audioEnabled, videoEnabled } = participant;
  const hasMediaStream = Boolean(stream);
  const shouldShowVideo = Boolean(videoEnabled && stream);
  const participantLabel = isSelf ? `${displayName} (Вы)` : displayName;

  useEffect(() => {
    const videoElement = videoReference.current;

    if (!videoElement) {
      return;
    }

    videoElement.srcObject = hasMediaStream ? stream : null;

    if (!hasMediaStream) {
      return;
    }

    let effectActive = true;
    videoElement.play().catch((error) => {
      const isAutoplayBlocked = error?.name === AUTOPLAY_BLOCKED_ERROR_NAME;

      if (effectActive && !isSelf && isAutoplayBlocked) {
        onPlaybackBlocked();
      }
    });

    return () => {
      effectActive = false;
      videoElement.srcObject = null;
    };
  }, [hasMediaStream, isSelf, onPlaybackBlocked, stream]);

  return (
    <article
      aria-label={`Видео участника ${participantLabel}`}
      className={classNames(styles.tile, {
        [styles.withoutVideo]: !shouldShowVideo,
      })}
    >
      <video
        aria-label={`Медиапоток участника ${participantLabel}`}
        autoPlay
        className={styles.video}
        data-room-media={!isSelf && hasMediaStream ? '' : undefined}
        muted={isSelf}
        playsInline
        ref={videoReference}
      />

      {!shouldShowVideo ? (
        <div className={styles.placeholder}>
          <span aria-hidden="true" className={styles.silhouette} />
          <span>Камера выключена</span>
        </div>
      ) : null}

      <div className={styles.overlay}>
        <span className={styles.name}>{participantLabel}</span>
        {!audioEnabled ? (
          <span
            aria-label="Микрофон выключен"
            className={styles.mutedBadge}
            title="Микрофон выключен"
          >
            <span aria-hidden="true" className={styles.microphoneOffIcon} />
            <span>Без звука</span>
          </span>
        ) : null}
      </div>

      {peerError ? (
        <div className={styles.peerError} role="status">
          Не удалось установить медиасоединение с этим участником
        </div>
      ) : null}
    </article>
  );
};
