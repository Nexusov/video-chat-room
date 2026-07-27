import cn from 'classnames';
import { PEER_CONNECTION_ERROR_MESSAGE } from './constants';
import { useVideoStream } from './hooks/useVideoStream';
import styles from './VideoTile.module.scss';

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
    const shouldShowVideo = Boolean(videoEnabled && stream);
    const participantLabel = isSelf ? `${displayName} (Вы)` : displayName;
    const videoReference = useVideoStream({
        stream,
        isSelf,
        onPlaybackBlocked,
    });

    return (
        <article
            aria-label={`Видео участника ${participantLabel}`}
            className={cn(styles.tile, {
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
                    {PEER_CONNECTION_ERROR_MESSAGE}
                </div>
            ) : null}
        </article>
    );
};

