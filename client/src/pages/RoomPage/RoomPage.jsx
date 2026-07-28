import { useCallback, useEffect, useRef, useState } from 'react';
import cn from 'classnames';
import { useNavigate, useParams } from 'react-router-dom';
import { usePendingParticipant } from '../../app/model/PendingParticipantContext';
import { useRoomSession } from '../../features/room-session';
import { validateRoomId } from '../../shared/utils';
import { Notice } from '../../shared/ui/Notice';
import { StatusView } from '../../shared/ui/StatusView';
import { ChatPanel } from '../../widgets/ChatPanel';
import { ParticipantsPanel } from '../../widgets/ParticipantsPanel';
import { RoomControls } from '../../widgets/RoomControls';
import { VideoGrid } from '../../widgets/VideoGrid';
import { NameGate } from './ui/NameGate/NameGate';
import { RoomStatusView } from './ui/RoomStatusView/RoomStatusView';
import { useAutoplayRecovery } from './hooks/useAutoplayRecovery';
import {
  DEFAULT_MEDIA_STATE,
  EMPTY_PEER_ERRORS,
  ROOM_PAGE_TEXT,
  ROOM_STATUS_CONFIG,
} from './constants';
import { getDisplayedParticipants } from './utils/getDisplayedParticipants';
import { normalizeMediaWarnings } from './utils/normalizeMediaWarnings';
import { runSessionAction } from './utils/runSessionAction';
import styles from './RoomPage.module.scss';
/** Active room page that maps session states onto explicit Russian UI. */
export const RoomPage = () => {
  const navigate = useNavigate();
  const { roomId = '' } = useParams();
  const { pendingParticipant, setPendingParticipant } = usePendingParticipant();
  const roomValidation = validateRoomId(roomId);
  const isPendingParticipantForRoom =
    pendingParticipant?.roomId === roomValidation.value;
  const initialDisplayName = isPendingParticipantForRoom
    ? pendingParticipant.displayName
    : '';
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [actionError, setActionError] = useState('');
  const isMountedRef = useRef(true);
  const sessionRoomId = roomValidation.isValid ? roomValidation.value : '';
  const sessionDisplayName = roomValidation.isValid ? displayName : '';
  const {
    status,
    error,
    selfParticipantId,
    participants,
    messages,
    mediaState,
    mediaWarnings,
    peerErrors,
    localStream,
    getRemoteStream,
    retry,
    leave,
    toggleMicrophone,
    toggleCamera,
    sendMessage,
  } = useRoomSession({
    roomId: sessionRoomId,
    displayName: sessionDisplayName,
  });
  const safeParticipants = participants || [];
  const safeMessages = messages || [];
  const safeMediaWarnings = mediaWarnings || [];
  const safeMediaState = mediaState || DEFAULT_MEDIA_STATE;
  const safePeerErrors = peerErrors || EMPTY_PEER_ERRORS;
  const normalizedMediaWarnings = normalizeMediaWarnings(safeMediaWarnings);
  const displayedParticipants = getDisplayedParticipants({
    participants: safeParticipants,
    selfParticipantId,
    mediaState: safeMediaState,
  });
  const { handleEnableSound, handlePlaybackBlocked, isAutoplayBlocked } =
    useAutoplayRecovery({ onError: setActionError });
  const shouldShowRoomStatus = Boolean(ROOM_STATUS_CONFIG[status]);
  const hasRoomNotices = Boolean(
    normalizedMediaWarnings.length || isAutoplayBlocked || actionError,
  );
  const callAreaClassName = cn(styles.callArea, {
    [styles.callAreaWithoutNotices]: !hasRoomNotices,
  });

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isPendingParticipantForRoom) {
      return;
    }

    setPendingParticipant(null);
  }, [isPendingParticipantForRoom, setPendingParticipant]);

  /** Stores the name entered for a direct room URL. */
  const handleJoin = (validatedDisplayName) => {
    setDisplayName(validatedDisplayName);
  };

  /** Runs a session action and exposes its error without hiding the room. */
  const runRoomAction = useCallback(
    (action) =>
      runSessionAction({
        action,
        isMounted: () => isMountedRef.current,
        onClearError: () => setActionError(''),
        onError: setActionError,
      }),
    [],
  );
  /** Retries a rejected or disconnected manual room entry. */
  const handleRetry = useCallback(
    () => runRoomAction(retry),
    [retry, runRoomAction],
  );
  /** Toggles the local microphone through the session controller. */
  const handleToggleMicrophone = useCallback(
    () => runRoomAction(toggleMicrophone),
    [runRoomAction, toggleMicrophone],
  );
  /** Toggles the local camera through the session controller. */
  const handleToggleCamera = useCallback(
    () => runRoomAction(toggleCamera),
    [runRoomAction, toggleCamera],
  );

  /** Performs idempotent room cleanup before showing the left state. */
  const handleLeave = useCallback(
    () => runRoomAction(leave),
    [leave, runRoomAction],
  );

  /** Returns to the start page without preserving participant data. */
  const handleReturnHome = () => {
    navigate('/');
  };

  if (!roomValidation.isValid) {
    return (
      <StatusView
        actionLabel="На главную"
        description={roomValidation.error}
        onAction={handleReturnHome}
        title="Некорректная ссылка на комнату"
      />
    );
  }

  if (!displayName) {
    return <NameGate onJoin={handleJoin} />;
  }

  if (shouldShowRoomStatus) {
    return (
      <RoomStatusView
        error={error}
        onRetry={handleRetry}
        onReturnHome={handleReturnHome}
        status={status}
      />
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p>Видеочат-комната</p>
          <h1>Встреча</h1>
        </div>
        <span className={styles.roomId} title={roomId}>
          Комната: {roomId}
        </span>
      </header>

      <section className={styles.workspace}>
        <div className={callAreaClassName}>
          <div className={styles.notices}>
            {normalizedMediaWarnings.map(({ key, message }) => (
              <Notice key={key}>{message}</Notice>
            ))}
            {isAutoplayBlocked ? (
              <Notice>{ROOM_PAGE_TEXT.AUTOPLAY_NOTICE}</Notice>
            ) : null}
            {actionError ? (
              <Notice role="alert" tone="error">
                {actionError}
              </Notice>
            ) : null}
          </div>

          <VideoGrid
            className={styles.videoGrid}
            getRemoteStream={getRemoteStream}
            localStream={localStream}
            onPlaybackBlocked={handlePlaybackBlocked}
            participants={displayedParticipants}
            peerErrors={safePeerErrors}
            selfParticipantId={selfParticipantId}
          />

          <RoomControls
            className={styles.roomControls}
            mediaState={safeMediaState}
            onEnableSound={handleEnableSound}
            onLeave={handleLeave}
            onToggleCamera={handleToggleCamera}
            onToggleMicrophone={handleToggleMicrophone}
            showEnableSound={isAutoplayBlocked}
          />
        </div>

        <aside className={styles.sidebar}>
          <ParticipantsPanel
            participants={displayedParticipants}
            selfParticipantId={selfParticipantId}
          />
          <div className={styles.divider} />
          <ChatPanel messages={safeMessages} onSendMessage={sendMessage} />
        </aside>
      </section>
    </main>
  );
};
