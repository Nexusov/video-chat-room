import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { usePendingParticipant } from '../../app/model/PendingParticipantContext';
import {
  ROOM_SESSION_STATUS,
  useRoomSession,
} from '../../features/room-session';
import { validateRoomId } from '../../shared/utils';
import { Notice } from '../../shared/ui/Notice';
import { StatusView } from '../../shared/ui/StatusView';
import { ChatPanel } from '../../widgets/ChatPanel';
import { ParticipantsPanel } from '../../widgets/ParticipantsPanel';
import { RoomControls } from '../../widgets/RoomControls';
import { VideoGrid } from '../../widgets/VideoGrid';
import { NameGate } from './ui/NameGate/NameGate';
import styles from './RoomPage.module.scss';

const DEFAULT_MEDIA_STATE = {
  audioEnabled: false,
  videoEnabled: false,
};

const EMPTY_PEER_ERRORS = {};
const AUTOPLAY_BLOCKED_ERROR_NAME = 'NotAllowedError';

/** Active room page that maps session states onto explicit Russian UI. */
export const RoomPage = () => {
  const navigate = useNavigate();
  const { roomId = '' } = useParams();
  const { pendingParticipant, setPendingParticipant } =
    usePendingParticipant();
  const roomValidation = validateRoomId(roomId);
  const isPendingParticipantForRoom =
    pendingParticipant?.roomId === roomValidation.value;
  const initialDisplayName = isPendingParticipantForRoom
    ? pendingParticipant.displayName
    : '';
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [actionError, setActionError] = useState('');
  const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);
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
  const normalizedMediaWarnings = safeMediaWarnings.map(
    (warning, warningIndex) => ({
      key:
        typeof warning === 'string'
          ? `${warning}-${warningIndex}`
          : `${warning.code}-${warningIndex}`,
      message: typeof warning === 'string' ? warning : warning.message,
    }),
  );
  const displayedParticipants = safeParticipants.map((participant) => {
    if (participant.id !== selfParticipantId) {
      return participant;
    }

    return {
      ...participant,
      ...safeMediaState,
    };
  });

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
  const runSessionAction = async (action) => {
    setActionError('');
    const actionResult = await action();

    if (!actionResult.ok) {
      setActionError(actionResult.error.message);
    }

    return actionResult;
  };

  /** Retries a rejected or disconnected manual room entry. */
  const handleRetry = () => runSessionAction(retry);

  /** Toggles the local microphone through the session controller. */
  const handleToggleMicrophone = () => runSessionAction(toggleMicrophone);

  /** Toggles the local camera through the session controller. */
  const handleToggleCamera = () => runSessionAction(toggleCamera);

  /** Performs idempotent room cleanup before showing the left state. */
  const handleLeave = () => runSessionAction(leave);

  /** Marks autoplay as blocked after a rejected media play request. */
  const handlePlaybackBlocked = useCallback(() => {
    setIsAutoplayBlocked(true);
  }, []);

  /** Retries all room media elements after an explicit user gesture. */
  const handleEnableSound = async () => {
    const mediaElements = Array.from(
      document.querySelectorAll('[data-room-media]'),
    );
    const playbackResults = await Promise.allSettled(
      mediaElements.map((mediaElement) => mediaElement.play()),
    );
    const isAutoplayStillBlocked = playbackResults.some(
      ({ status: playbackStatus, reason }) => (
        playbackStatus === 'rejected'
        && reason?.name === AUTOPLAY_BLOCKED_ERROR_NAME
      ),
    );

    if (isAutoplayStillBlocked) {
      setActionError(
        'Браузер по-прежнему блокирует воспроизведение. Проверьте настройки сайта.',
      );

      return;
    }

    setActionError('');
    setIsAutoplayBlocked(false);
  };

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

  if (
    status === ROOM_SESSION_STATUS.IDLE ||
    status === ROOM_SESSION_STATUS.JOINING
  ) {
    return (
      <StatusView
        description="Запрашиваем доступ к устройствам и подключаемся к комнате."
        title="Подключение…"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.ROOM_FULL) {
    return (
      <StatusView
        actionLabel="Повторить вход"
        description={
          error?.message || 'В комнате уже находятся четыре участника.'
        }
        onAction={handleRetry}
        title="Комната заполнена"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.UNSUPPORTED) {
    return (
      <StatusView
        actionLabel="На главную"
        description="Откройте ссылку в актуальной версии Chrome, Firefox или Edge."
        onAction={handleReturnHome}
        title="WebRTC не поддерживается"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.SERVER_UNAVAILABLE) {
    return (
      <StatusView
        actionLabel="Повторить подключение"
        description={
          error?.message || 'Сигнальный сервер сейчас недоступен.'
        }
        onAction={handleRetry}
        title="Не удалось подключиться к серверу"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.CONNECTION_LOST) {
    return (
      <StatusView
        actionLabel="Войти снова"
        description="Соединение с комнатой завершено. Автоматическое переподключение отключено."
        onAction={handleRetry}
        title="Соединение прервано"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.LEAVING) {
    return (
      <StatusView
        description="Останавливаем устройства и закрываем соединения."
        title="Выходим из комнаты…"
      />
    );
  }

  if (status === ROOM_SESSION_STATUS.LEFT) {
    return (
      <StatusView
        actionLabel="На главную"
        description="Камера, микрофон и соединения этой вкладки остановлены."
        onAction={handleReturnHome}
        title="Вы вышли из комнаты"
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
        <div className={styles.callArea}>
          <div className={styles.notices}>
            {normalizedMediaWarnings.map(({ key, message }) => (
              <Notice key={key}>{message}</Notice>
            ))}
            {isAutoplayBlocked ? (
              <Notice>
                Браузер заблокировал автозапуск звука. Нажмите «Включить
                звук».
              </Notice>
            ) : null}
            {actionError ? (
              <Notice role="alert" tone="error">
                {actionError}
              </Notice>
            ) : null}
          </div>

          <VideoGrid
            getRemoteStream={getRemoteStream}
            localStream={localStream}
            onPlaybackBlocked={handlePlaybackBlocked}
            participants={displayedParticipants}
            peerErrors={safePeerErrors}
            selfParticipantId={selfParticipantId}
          />

          <RoomControls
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
