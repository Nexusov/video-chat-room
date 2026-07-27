import cn from 'classnames';
import { VideoTile } from './ui/VideoTile/VideoTile';
import { createVideoTiles } from './utils/createVideoTiles';
import styles from './VideoGrid.module.scss';

/** Adaptive media grid for the local participant and up to three peers */
export const VideoGrid = ({
    participants,
    selfParticipantId,
    localStream,
    getRemoteStream,
    peerErrors,
    onPlaybackBlocked,
}) => {
    const tiles = createVideoTiles({
        participants,
        selfParticipantId,
        localStream,
        getRemoteStream,
        peerErrors,
    });
    const gridClassName = cn(styles.grid, styles[`participants${tiles.length}`]);

    return (
        <section aria-label="Видеопотоки участников" className={gridClassName}>
            {tiles.map(({ participant, isSelf, stream, peerError }) => (
                <VideoTile
                    isSelf={isSelf}
                    key={participant.id}
                    onPlaybackBlocked={onPlaybackBlocked}
                    participant={participant}
                    peerError={peerError}
                    stream={stream}
                />
            ))}
        </section>
    );
};

