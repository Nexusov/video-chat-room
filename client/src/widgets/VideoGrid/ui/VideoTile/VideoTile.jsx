import cn from 'classnames';
import { MicOff, UserRound } from 'lucide-react';
import { PEER_CONNECTION_ERROR_MESSAGE } from './constants';
import { useSpeakingDetection } from './hooks/useSpeakingDetection';
import { useVideoStream } from './hooks/useVideoStream';
import styles from './VideoTile.module.scss';

/** Returns whether a remote stream currently supplies usable video frames */
const hasActiveVideoTrack = (stream) => {
  if (typeof stream?.getVideoTracks !== 'function') {
    return false;
  }

  return stream.getVideoTracks().some(({ muted, readyState }) => {
    const isLiveTrack = readyState !== 'ended';

    return isLiveTrack && !muted;
  });
};

/** Connects a media stream to one participant video tile */
export const VideoTile = ({
  participant,
  stream = null,
  isSelf = false,
  peerError = '',
  onPlaybackBlocked,
}) => {
  const { displayName, audioEnabled, videoEnabled } = participant;
  const hasMediaStream = Boolean(stream);
  const canInspectRemoteVideoTrack =
    !isSelf && typeof stream?.getVideoTracks === 'function';
  const shouldShowVideo = canInspectRemoteVideoTrack
    ? hasActiveVideoTrack(stream)
    : Boolean(videoEnabled && stream);
  const isSpeaking = useSpeakingDetection({ stream, audioEnabled });
  const tileClassName = cn(styles.tile, {
    [styles.speaking]: isSpeaking,
    [styles.withoutVideo]: !shouldShowVideo,
  });
  const participantLabel = isSelf ? `${displayName} (Вы)` : displayName;
  const videoReference = useVideoStream({
    stream,
    isSelf,
    onPlaybackBlocked,
  });

  return (
    <article
      aria-label={`Видео участника ${participantLabel}`}
      className={tileClassName}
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
          <UserRound className={styles.placeholderIcon} />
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
            <MicOff className={styles.mutedIcon} />
            <span>Без звука</span>
          </span>
        ) : null}
      </div>

      {peerError ? (
        <div className={styles.peerError} role="status">
          {PEER_CONNECTION_ERROR_MESSAGE}
        </div>
      ) : null}
    </article>
  );
};
