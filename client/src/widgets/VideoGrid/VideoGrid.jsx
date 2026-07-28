import cn from 'classnames';
import { VideoTile } from './ui/VideoTile/VideoTile';
import { createVideoTiles } from './utils/createVideoTiles';
import styles from './VideoGrid.module.scss';

const MINIMUM_LAYOUT_PARTICIPANTS = 1;
const MAXIMUM_LAYOUT_PARTICIPANTS = 4;

/** Adaptive media grid for the current room participants */
export const VideoGrid = ({
  className = '',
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
  const participantCount = tiles.length;
  const boundedParticipantCount = Math.min(
    Math.max(participantCount, MINIMUM_LAYOUT_PARTICIPANTS),
    MAXIMUM_LAYOUT_PARTICIPANTS,
  );
  const participantCountClassName =
    styles[`participants${boundedParticipantCount}`];
  const gridClassName = cn(
    styles.grid,
    participantCountClassName,
    className,
  );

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
