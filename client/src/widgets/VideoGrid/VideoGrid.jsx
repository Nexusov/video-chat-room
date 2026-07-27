import classNames from 'classnames';
import { VideoTile } from './ui/VideoTile/VideoTile';
import styles from './VideoGrid.module.scss';

/** Adaptive media grid for the local participant and up to three peers. */
export const VideoGrid = ({
  participants,
  selfParticipantId,
  localStream,
  getRemoteStream,
  peerErrors,
  onPlaybackBlocked,
}) => {
  const selfParticipant = participants.find(
    ({ id }) => id === selfParticipantId,
  );
  const remoteParticipants = participants.filter(
    ({ id }) => id !== selfParticipantId,
  );
  const orderedParticipants = selfParticipant
    ? [selfParticipant, ...remoteParticipants]
    : remoteParticipants;
  const tiles = orderedParticipants.map((participant) => {
    const isSelf = participant.id === selfParticipantId;
    const stream = isSelf
      ? localStream
      : getRemoteStream(participant.id) || null;

    return {
      participant,
      isSelf,
      stream,
      peerError: peerErrors[participant.id] || '',
    };
  });
  const gridClassName = classNames(
    styles.grid,
    styles[`participants${tiles.length}`],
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
