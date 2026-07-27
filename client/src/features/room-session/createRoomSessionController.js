import { createLocalMediaManager } from '../local-media';
import { createSocket, SOCKET_EVENTS } from '../../shared/api';
import {
  CLIENT_ERROR_CODE,
  MEDIA_KIND,
  ROOM_SESSION_STATUS,
  SOCKET_ACK_TIMEOUT_MILLISECONDS,
  SOCKET_CONNECTION_TIMEOUT_MILLISECONDS,
} from '../../shared/config/constants';
import { createPeerManager } from '../../shared/lib/webrtc';
import {
  isWebRtcSupported,
  validateChatMessage,
  validateDisplayName,
  validateRoomId,
} from '../../shared/utils';

const INITIAL_MEDIA_STATE = Object.freeze({
  audioEnabled: false,
  videoEnabled: false,
});

/** Creates a normalized action failure for UI consumers. */
const createFailure = ({ code, message }) => ({
  ok: false,
  error: { code, message },
});

/** Converts a successful Socket.io response into the public action contract. */
const createSuccess = (data = {}) => ({
  ok: true,
  data,
});

/** Returns a safe server failure without exposing transport internals. */
const normalizeAcknowledgement = (response) => {
  if (response?.ok) {
    return createSuccess(response.data ?? {});
  }

  return createFailure({
    code: response?.error?.code ?? CLIENT_ERROR_CODE.INTERNAL_ERROR,
    message: response?.error?.message ?? 'Не удалось выполнить запрос.',
  });
};

/** Emits one acknowledged event with a finite client-side timeout. */
const emitWithAcknowledgement = ({ socket, event, payload }) => new Promise((resolve) => {
  let completed = false;

  /** Resolves the acknowledgement only once and cancels its timeout. */
  const complete = (result) => {
    if (completed) {
      return;
    }

    completed = true;
    globalThis.clearTimeout(timeoutId);
    resolve(result);
  };

  const timeoutId = globalThis.setTimeout(() => {
    complete(createFailure({
      code: CLIENT_ERROR_CODE.REQUEST_TIMEOUT,
      message: 'Сервер не ответил вовремя.',
    }));
  }, SOCKET_ACK_TIMEOUT_MILLISECONDS);

  socket.emit(event, payload, (response) => complete(normalizeAcknowledgement(response)));
});

/** Waits for the manually started socket connection without enabling reconnection. */
const waitForSocketConnection = (socket) => new Promise((resolve) => {
  let completed = false;

  /** Removes temporary listeners and resolves the initial connection attempt. */
  const complete = (result) => {
    if (completed) {
      return;
    }

    completed = true;
    globalThis.clearTimeout(timeoutId);
    socket.off('connect', handleConnect);
    socket.off('connect_error', handleConnectError);
    resolve(result);
  };

  /** Handles a successful manual Socket.io connection. */
  const handleConnect = () => complete(createSuccess());

  /** Handles a failed initial connection with a safe user-facing message. */
  const handleConnectError = () => complete(createFailure({
    code: CLIENT_ERROR_CODE.SERVER_UNAVAILABLE,
    message: 'Сервер недоступен. Проверьте подключение и повторите попытку.',
  }));

  const timeoutId = globalThis.setTimeout(handleConnectError, SOCKET_CONNECTION_TIMEOUT_MILLISECONDS);

  socket.on('connect', handleConnect);
  socket.on('connect_error', handleConnectError);
  socket.connect();
});

/** Upserts one canonical participant without changing unrelated entries. */
const upsertParticipant = ({ participants, participant }) => {
  const participantIndex = participants.findIndex(({ id }) => id === participant.id);

  if (participantIndex < 0) {
    return [...participants, participant];
  }

  return participants.map((currentParticipant) => (
    currentParticipant.id === participant.id ? participant : currentParticipant
  ));
};

/** Appends a message once while accepting payloads without a system message. */
const appendMessage = ({ messages, message }) => {
  if (!message) {
    return messages;
  }

  const alreadyContainsMessage = messages.some(({ id }) => id === message.id);

  if (alreadyContainsMessage) {
    return messages;
  }

  return [...messages, message];
};

/** Creates the lifecycle controller that keeps browser objects outside React state. */
export const createRoomSessionController = ({
  roomId,
  displayName,
  socketFactory = createSocket,
  localMediaFactory = createLocalMediaManager,
  peerManagerFactory = createPeerManager,
  webRtcSupportCheck = isWebRtcSupported,
} = {}) => {
  let snapshot = {
    status: ROOM_SESSION_STATUS.IDLE,
    error: null,
    selfParticipantId: null,
    participants: [],
    messages: [],
    mediaState: INITIAL_MEDIA_STATE,
    mediaWarnings: [],
    peerErrors: {},
    localStreamRevision: 0,
    remoteStreamsRevision: 0,
  };
  const subscribers = new Set();
  const intentionallyDisconnectedSockets = new WeakSet();
  let socket = null;
  let localMediaManager = null;
  let peerManager = null;
  let socketListeners = [];
  let generation = 0;
  let canPublish = true;
  let destroyed = false;

  /** Publishes a new immutable UI snapshot while the controller is mounted. */
  const setSnapshot = (updates) => {
    if (!canPublish) {
      return;
    }

    snapshot = { ...snapshot, ...updates };
    subscribers.forEach((subscriber) => subscriber());
  };

  /** Returns whether an async callback belongs to the current join attempt. */
  const isCurrentGeneration = (attemptGeneration) => (
    canPublish && generation === attemptGeneration
  );

  /** Registers a listener whose exact reference is removed during cleanup. */
  const registerSocketListener = ({ event, listener }) => {
    socket.on(event, listener);
    socketListeners.push({ event, listener });
  };

  /** Sends signaling only through the socket that owns the current attempt. */
  const sendAttemptSignal = async ({
    event,
    payload,
    attemptSocket,
    attemptGeneration,
  }) => {
    const isActiveAttempt = socket === attemptSocket
      && isCurrentGeneration(attemptGeneration)
      && attemptSocket.connected;

    if (!isActiveAttempt) {
      throw new Error('Socket connection is unavailable');
    }

    const result = await emitWithAcknowledgement({
      socket: attemptSocket,
      event,
      payload,
    });

    if (!result.ok) {
      throw new Error(result.error.message);
    }

    return result;
  };

  /** Publishes the actual local media flags to the canonical server participant. */
  const publishMediaState = async ({
    attemptSocket = socket,
    attemptGeneration = generation,
  } = {}) => {
    const isActiveAttempt = socket === attemptSocket
      && isCurrentGeneration(attemptGeneration)
      && attemptSocket?.connected
      && snapshot.status === ROOM_SESSION_STATUS.ACTIVE;

    if (!isActiveAttempt) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Медиа можно изменить только в активной комнате.',
      });
    }

    return emitWithAcknowledgement({
      socket: attemptSocket,
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
      payload: localMediaManager.getState(),
    });
  };

  /** Runs an incoming peer operation without creating an unhandled promise rejection. */
  const runPeerTask = async ({
    participantId,
    task,
    attemptGeneration = generation,
  }) => {
    try {
      await task();
    } catch {
      if (!isCurrentGeneration(attemptGeneration)) {
        return;
      }

      setSnapshot({
        peerErrors: {
          ...snapshot.peerErrors,
          [participantId]: 'Не удалось установить медиасоединение с участником.',
        },
      });
    }
  };

  /** Removes listeners and browser resources idempotently for the active attempt. */
  const cleanupResources = ({ emitLeave = false } = {}) => {
    const socketToCleanup = socket;
    const mediaToCleanup = localMediaManager;
    const peersToCleanup = peerManager;
    const listenersToCleanup = socketListeners;
    socket = null;
    localMediaManager = null;
    peerManager = null;
    socketListeners = [];

    if (socketToCleanup) {
      intentionallyDisconnectedSockets.add(socketToCleanup);
    }

    if (emitLeave && socketToCleanup?.connected) {
      socketToCleanup.emit(SOCKET_EVENTS.ROOM_LEAVE, {});
    }

    listenersToCleanup.forEach(({ event, listener }) => {
      socketToCleanup?.off(event, listener);
    });
    peersToCleanup?.close();
    mediaToCleanup?.stop();

    if (socketToCleanup) {
      socketToCleanup.disconnect();
    }
  };

  /** Handles an unexpected active-session disconnect and frees all local resources. */
  const handleUnexpectedDisconnect = async ({ disconnectedSocket, attemptGeneration }) => {
    const wasIntentional = intentionallyDisconnectedSockets.has(disconnectedSocket);
    const wasActive = snapshot.status === ROOM_SESSION_STATUS.ACTIVE;
    const wasJoining = snapshot.status === ROOM_SESSION_STATUS.JOINING;
    const shouldHandleDisconnect = wasActive || wasJoining;

    if (wasIntentional || !shouldHandleDisconnect || !isCurrentGeneration(attemptGeneration)) {
      return;
    }

    generation += 1;
    await cleanupResources();
    const status = wasActive
      ? ROOM_SESSION_STATUS.CONNECTION_LOST
      : ROOM_SESSION_STATUS.SERVER_UNAVAILABLE;
    const error = wasActive
      ? {
        code: CLIENT_ERROR_CODE.CONNECTION_LOST,
        message: 'Соединение с сервером потеряно. Войдите в комнату заново.',
      }
      : {
        code: CLIENT_ERROR_CODE.SERVER_UNAVAILABLE,
        message: 'Соединение с сервером прервано во время входа. Повторите попытку.',
      };
    setSnapshot({
      status,
      error,
      mediaState: INITIAL_MEDIA_STATE,
    });
  };

  /** Binds canonical room, chat, media, signaling, and disconnect events once. */
  const bindSocketListeners = (attemptGeneration) => {
    const activeSocket = socket;
    const guarded = (listener) => (payload) => {
      if (isCurrentGeneration(attemptGeneration)) {
        listener(payload);
      }
    };

    registerSocketListener({
      event: SOCKET_EVENTS.ROOM_PARTICIPANT_JOINED,
      listener: guarded(({ participant, systemMessage }) => {
        setSnapshot({
          participants: upsertParticipant({ participants: snapshot.participants, participant }),
          messages: appendMessage({ messages: snapshot.messages, message: systemMessage }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.ROOM_PARTICIPANT_LEFT,
      listener: guarded(({ participantId, participants, systemMessage }) => {
        peerManager?.removePeer(participantId);
        setSnapshot({
          participants: Array.isArray(participants)
            ? participants
            : snapshot.participants.filter(({ id }) => id !== participantId),
          messages: appendMessage({ messages: snapshot.messages, message: systemMessage }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATED,
      listener: guarded(({ participantId, audioEnabled, videoEnabled }) => {
        const participant = snapshot.participants.find(({ id }) => id === participantId);

        if (!participant) {
          return;
        }

        setSnapshot({
          participants: upsertParticipant({
            participants: snapshot.participants,
            participant: { ...participant, audioEnabled, videoEnabled },
          }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.CHAT_MESSAGE,
      listener: guarded(({ message }) => {
        setSnapshot({
          messages: appendMessage({ messages: snapshot.messages, message }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.WEBRTC_OFFER,
      listener: guarded(({ sourceParticipantId, description }) => {
        runPeerTask({
          participantId: sourceParticipantId,
          task: () => peerManager.handleOffer({ sourceParticipantId, description }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.WEBRTC_ANSWER,
      listener: guarded(({ sourceParticipantId, description }) => {
        runPeerTask({
          participantId: sourceParticipantId,
          task: () => peerManager.handleAnswer({ sourceParticipantId, description }),
        });
      }),
    });
    registerSocketListener({
      event: SOCKET_EVENTS.WEBRTC_ICE_CANDIDATE,
      listener: guarded(({ sourceParticipantId, candidate }) => {
        runPeerTask({
          participantId: sourceParticipantId,
          task: () => peerManager.handleIceCandidate({ sourceParticipantId, candidate }),
        });
      }),
    });
    registerSocketListener({
      event: 'disconnect',
      listener: () => handleUnexpectedDisconnect({
        disconnectedSocket: activeSocket,
        attemptGeneration,
      }),
    });
  };

  /** Creates attempt-scoped media, socket, and WebRTC services with guarded callbacks. */
  const createAttemptResources = (attemptGeneration) => {
    socket = socketFactory();
    const attemptSocket = socket;
    let attemptPeerManager = null;
    localMediaManager = localMediaFactory({
      onStateChange: (mediaState) => {
        if (isCurrentGeneration(attemptGeneration)) {
          const participants = snapshot.selfParticipantId
            ? snapshot.participants.map((participant) => (
              participant.id === snapshot.selfParticipantId
                ? { ...participant, ...mediaState }
                : participant
            ))
            : snapshot.participants;
          setSnapshot({
            mediaState,
            participants,
            localStreamRevision: snapshot.localStreamRevision + 1,
          });
        }
      },
      onWarningsChange: (mediaWarnings) => {
        if (isCurrentGeneration(attemptGeneration)) {
          setSnapshot({ mediaWarnings });
        }
      },
      onTrackEnded: async ({ kind }) => {
        if (!isCurrentGeneration(attemptGeneration)) {
          return;
        }

        await attemptPeerManager?.replaceTrack({ kind, track: null });
        await publishMediaState({ attemptSocket, attemptGeneration });
      },
    });
    const attemptMediaManager = localMediaManager;
    peerManager = peerManagerFactory({
      getLocalTrack: (kind) => attemptMediaManager.getTrack(kind),
      sendSignal: ({ event, payload }) => sendAttemptSignal({
        event,
        payload,
        attemptSocket,
        attemptGeneration,
      }),
      onRemoteStream: () => {
        if (isCurrentGeneration(attemptGeneration)) {
          setSnapshot({ remoteStreamsRevision: snapshot.remoteStreamsRevision + 1 });
        }
      },
      onRemoteStreamRemoved: () => {
        if (isCurrentGeneration(attemptGeneration)) {
          setSnapshot({ remoteStreamsRevision: snapshot.remoteStreamsRevision + 1 });
        }
      },
      onPeerError: ({ participantId, message }) => {
        if (isCurrentGeneration(attemptGeneration)) {
          setSnapshot({
            peerErrors: { ...snapshot.peerErrors, [participantId]: message },
          });
        }
      },
    });
    attemptPeerManager = peerManager;
    bindSocketListeners(attemptGeneration);
  };

  /** Starts a fresh manual join attempt and offers only to existing participants. */
  const join = async () => {
    if (destroyed) {
      destroyed = false;
      canPublish = true;
      snapshot = {
        ...snapshot,
        status: ROOM_SESSION_STATUS.IDLE,
        error: null,
      };
    }

    const isBusy = [ROOM_SESSION_STATUS.JOINING, ROOM_SESSION_STATUS.ACTIVE].includes(snapshot.status);

    if (isBusy) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Подключение уже выполняется или комната активна.',
      });
    }

    const roomValidation = validateRoomId(roomId);
    const nameValidation = validateDisplayName(displayName);

    if (!roomValidation.isValid || !nameValidation.isValid) {
      const message = roomValidation.error ?? nameValidation.error;
      setSnapshot({ status: ROOM_SESSION_STATUS.IDLE, error: {
        code: CLIENT_ERROR_CODE.INVALID_INPUT,
        message,
      } });

      return createFailure({ code: CLIENT_ERROR_CODE.INVALID_INPUT, message });
    }

    if (!webRtcSupportCheck()) {
      const error = {
        code: CLIENT_ERROR_CODE.UNSUPPORTED,
        message: 'WebRTC не поддерживается этим браузером.',
      };
      setSnapshot({ status: ROOM_SESSION_STATUS.UNSUPPORTED, error });

      return createFailure(error);
    }

    canPublish = true;
    generation += 1;
    const attemptGeneration = generation;
    setSnapshot({
      status: ROOM_SESSION_STATUS.JOINING,
      error: null,
      selfParticipantId: null,
      participants: [],
      messages: [],
      mediaState: INITIAL_MEDIA_STATE,
      mediaWarnings: [],
      peerErrors: {},
    });

    try {
      createAttemptResources(attemptGeneration);
      const mediaResult = await localMediaManager.initialize();

      if (!isCurrentGeneration(attemptGeneration)) {
        return createFailure({
          code: CLIENT_ERROR_CODE.INVALID_STATE,
          message: 'Попытка входа отменена.',
        });
      }

      setSnapshot({
        mediaState: mediaResult.state,
        mediaWarnings: mediaResult.warnings,
        localStreamRevision: snapshot.localStreamRevision + 1,
      });
      const connectionResult = await waitForSocketConnection(socket);

      if (!isCurrentGeneration(attemptGeneration)) {
        return createFailure({
          code: CLIENT_ERROR_CODE.INVALID_STATE,
          message: 'Попытка входа отменена.',
        });
      }

      if (!connectionResult.ok) {
        await cleanupResources();
        setSnapshot({
          status: ROOM_SESSION_STATUS.SERVER_UNAVAILABLE,
          error: connectionResult.error,
          mediaState: INITIAL_MEDIA_STATE,
        });

        return connectionResult;
      }

      const joinResult = await emitWithAcknowledgement({
        socket,
        event: SOCKET_EVENTS.ROOM_JOIN,
        payload: {
          roomId: roomValidation.value,
          displayName: nameValidation.value,
          ...localMediaManager.getState(),
        },
      });

      if (!isCurrentGeneration(attemptGeneration) || !socket?.connected) {
        return createFailure({
          code: CLIENT_ERROR_CODE.INVALID_STATE,
          message: 'Попытка входа отменена.',
        });
      }

      if (!joinResult.ok) {
        await cleanupResources();
        const isRoomFull = joinResult.error?.code === CLIENT_ERROR_CODE.ROOM_FULL;
        setSnapshot({
          status: isRoomFull
            ? ROOM_SESSION_STATUS.ROOM_FULL
            : ROOM_SESSION_STATUS.SERVER_UNAVAILABLE,
          error: joinResult.error,
          mediaState: INITIAL_MEDIA_STATE,
        });

        return joinResult;
      }

      const {
        selfParticipantId,
        existingParticipants = [],
        participants = [],
        messages = [],
      } = joinResult.data;
      setSnapshot({
        status: ROOM_SESSION_STATUS.ACTIVE,
        error: null,
        selfParticipantId,
        participants,
        messages,
      });
      void publishMediaState({
        attemptSocket: socket,
        attemptGeneration,
      });
      await Promise.allSettled(existingParticipants.map(({ id }) => peerManager.createOffer(id)));

      return joinResult;
    } catch {
      if (isCurrentGeneration(attemptGeneration)) {
        await cleanupResources();
        const error = {
          code: CLIENT_ERROR_CODE.INTERNAL_ERROR,
          message: 'Не удалось войти в комнату. Повторите попытку.',
        };
        setSnapshot({
          status: ROOM_SESSION_STATUS.SERVER_UNAVAILABLE,
          error,
          mediaState: INITIAL_MEDIA_STATE,
        });

        return createFailure(error);
      }

      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Попытка входа отменена.',
      });
    }
  };

  /** Toggles one local media kind, replaces stable senders, and broadcasts actual flags. */
  const toggleMedia = async ({ kind }) => {
    if (snapshot.status !== ROOM_SESSION_STATUS.ACTIVE || !localMediaManager) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Медиа можно изменить только в активной комнате.',
      });
    }

    const attemptGeneration = generation;
    const attemptSocket = socket;
    const attemptMediaManager = localMediaManager;
    const attemptPeerManager = peerManager;
    const track = kind === MEDIA_KIND.AUDIO
      ? await attemptMediaManager.toggleAudio()
      : await attemptMediaManager.toggleVideo();
    const isActiveAttempt = isCurrentGeneration(attemptGeneration)
      && socket === attemptSocket
      && localMediaManager === attemptMediaManager
      && peerManager === attemptPeerManager;

    if (!isActiveAttempt) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Сеанс комнаты уже завершён.',
      });
    }

    await attemptPeerManager.replaceTrack({ kind, track });

    return publishMediaState({ attemptSocket, attemptGeneration });
  };

  /** Sends one validated plain-text chat message through the room server. */
  const sendMessage = async (text) => {
    const validation = validateChatMessage(text);

    if (!validation.isValid) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_INPUT,
        message: validation.error,
      });
    }

    if (snapshot.status !== ROOM_SESSION_STATUS.ACTIVE || !socket?.connected) {
      return createFailure({
        code: CLIENT_ERROR_CODE.INVALID_STATE,
        message: 'Сообщение можно отправить только в активной комнате.',
      });
    }

    return emitWithAcknowledgement({
      socket,
      event: SOCKET_EVENTS.CHAT_SEND,
      payload: { text: validation.value },
    });
  };

  /** Explicitly leaves the room and moves the controller to its final UI state. */
  const leave = async () => {
    if (snapshot.status === ROOM_SESSION_STATUS.LEFT) {
      return createSuccess();
    }

    generation += 1;
    setSnapshot({ status: ROOM_SESSION_STATUS.LEAVING, error: null });
    await cleanupResources({ emitLeave: true });
    setSnapshot({
      status: ROOM_SESSION_STATUS.LEFT,
      selfParticipantId: null,
      participants: [],
      mediaState: INITIAL_MEDIA_STATE,
    });

    return createSuccess();
  };

  /** Cleans up an unmounted hook without publishing late state updates. */
  const destroy = () => {
    generation += 1;
    destroyed = true;
    canPublish = false;

    return cleanupResources({ emitLeave: true });
  };

  return {
    destroy,
    getLocalStream: () => localMediaManager?.getStream() ?? null,
    getRemoteStream: (participantId) => peerManager?.getRemoteStream(participantId) ?? null,
    getSnapshot: () => snapshot,
    join,
    leave,
    retry: join,
    sendMessage,
    subscribe: (subscriber) => {
      subscribers.add(subscriber);

      return () => subscribers.delete(subscriber);
    },
    toggleCamera: () => toggleMedia({ kind: MEDIA_KIND.VIDEO }),
    toggleMicrophone: () => toggleMedia({ kind: MEDIA_KIND.AUDIO }),
  };
};
