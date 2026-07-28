import { createLocalMediaManager } from '../local-media';
import { createSocket, SOCKET_EVENTS } from '../../shared/api';
import { CLIENT_ERROR_CODE, MEDIA_KIND, ROOM_SESSION_STATUS } from '../../shared/config/constants';
import { createPeerManager } from '../../shared/lib/webrtc';
import {
    isWebRtcSupported,
    validateChatMessage,
    validateDisplayName,
    validateRoomId,
} from '../../shared/utils';
import { emitWithAcknowledgement } from './api/emitWithAcknowledgement';
import { waitForSocketConnection } from './api/waitForSocketConnection';
import { INITIAL_MEDIA_STATE, ROOM_SESSION_TEXT } from './constants';
import { createFailure, createSuccess } from './utils/createActionResult';
import { appendMessage } from './utils/appendMessage';
import { upsertParticipant } from './utils/upsertParticipant';

/** Creates the lifecycle controller that keeps browser objects outside React state */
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
    const pendingParticipantMediaStates = new Map();
    const intentionallyDisconnectedSockets = new WeakSet();
    let socket = null;
    let localMediaManager = null;
    let peerManager = null;
    let socketListeners = [];
    let generation = 0;
    let canPublish = true;
    let destroyed = false;

    /** Publishes a new immutable UI snapshot while the controller is mounted */
    const setSnapshot = (updates) => {
        if (!canPublish) {
            return;
        }

        snapshot = { ...snapshot, ...updates };
        subscribers.forEach((subscriber) => subscriber());
    };

    /** Removes one recovered or departed participant error without affecting others */
    const clearPeerError = (participantId) => {
        if (!(participantId in snapshot.peerErrors)) {
            return;
        }

        const nextPeerErrors = { ...snapshot.peerErrors };
        delete nextPeerErrors[participantId];
        setSnapshot({ peerErrors: nextPeerErrors });
    };

    /** Adds one non-fatal media warning while keeping the room active */
    const reportNonFatalMediaError = (error) => {
        const message = error?.message ?? ROOM_SESSION_TEXT.PEER_CONNECTION_FAILED;

        if (snapshot.mediaWarnings.includes(message)) {
            return;
        }

        setSnapshot({ mediaWarnings: [...snapshot.mediaWarnings, message] });
    };

    /** Returns whether an async callback belongs to the current join attempt */
    const isCurrentGeneration = (attemptGeneration) =>
        canPublish && generation === attemptGeneration;

    /** Registers a listener whose exact reference is removed during cleanup */
    const registerSocketListener = ({ event, listener }) => {
        socket.on(event, listener);
        socketListeners.push({ event, listener });
    };

    /** Applies the latest media event that arrived before participant metadata */
    const applyPendingParticipantMediaState = (participant) => {
        const mediaState = pendingParticipantMediaStates.get(participant.id);

        if (!mediaState) {
            return participant;
        }

        pendingParticipantMediaStates.delete(participant.id);

        return { ...participant, ...mediaState };
    };

    /** Sends signaling only through the socket that owns the current attempt */
    const sendAttemptSignal = async ({ event, payload, attemptSocket, attemptGeneration }) => {
        const isActiveAttempt =
            socket === attemptSocket &&
            isCurrentGeneration(attemptGeneration) &&
            attemptSocket.connected;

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

    /** Publishes the actual local media flags to the canonical server participant */
    const publishMediaState = async ({
        attemptSocket = socket,
        attemptGeneration = generation,
    } = {}) => {
        const isActiveAttempt =
            socket === attemptSocket &&
            isCurrentGeneration(attemptGeneration) &&
            attemptSocket?.connected &&
            snapshot.status === ROOM_SESSION_STATUS.ACTIVE;

        if (!isActiveAttempt) {
            return createFailure({
                code: CLIENT_ERROR_CODE.INVALID_STATE,
                message: ROOM_SESSION_TEXT.MEDIA_ACTIVE_ONLY,
            });
        }

        return emitWithAcknowledgement({
            socket: attemptSocket,
            event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATE,
            payload: localMediaManager.getState(),
        });
    };

    /** Publishes media state without escalating a non-fatal synchronization failure */
    const publishMediaStateSafely = async ({ attemptSocket, attemptGeneration }) => {
        try {
            const publishResult = await publishMediaState({
                attemptSocket,
                attemptGeneration,
            });

            if (!publishResult.ok && isCurrentGeneration(attemptGeneration)) {
                reportNonFatalMediaError(publishResult.error);
            }

            return publishResult;
        } catch (error) {
            if (isCurrentGeneration(attemptGeneration)) {
                reportNonFatalMediaError(error);
            }

            return createFailure({
                code: CLIENT_ERROR_CODE.INTERNAL_ERROR,
                message: error?.message ?? ROOM_SESSION_TEXT.PEER_CONNECTION_FAILED,
            });
        }
    };

    /** Replaces peer tracks without escalating already reported peer-local failures */
    const replaceTrackAcrossPeers = async ({ attemptPeerManager, kind, track }) => {
        if (!attemptPeerManager) {
            return;
        }

        try {
            await attemptPeerManager.replaceTrack({ kind, track });
        } catch (error) {
            if (!(error instanceof AggregateError)) {
                throw error;
            }
        }
    };

    /** Runs an incoming peer operation without creating an unhandled promise rejection */
    const runPeerTask = async ({ participantId, task, attemptGeneration = generation }) => {
        try {
            await task();
        } catch {
            if (!isCurrentGeneration(attemptGeneration)) {
                return;
            }

            setSnapshot({
                peerErrors: {
                    ...snapshot.peerErrors,
                    [participantId]: ROOM_SESSION_TEXT.PEER_CONNECTION_FAILED,
                },
            });
        }
    };

    /** Removes listeners and browser resources idempotently for the active attempt */
    const cleanupResources = ({ emitLeave = false } = {}) => {
        const socketToCleanup = socket;
        const mediaToCleanup = localMediaManager;
        const peersToCleanup = peerManager;
        const listenersToCleanup = socketListeners;
        socket = null;
        localMediaManager = null;
        peerManager = null;
        socketListeners = [];
        pendingParticipantMediaStates.clear();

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

    /** Handles an unexpected active-session disconnect and frees all local resources */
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
                  message: ROOM_SESSION_TEXT.CONNECTION_LOST,
              }
            : {
                  code: CLIENT_ERROR_CODE.SERVER_UNAVAILABLE,
                  message: ROOM_SESSION_TEXT.CONNECTION_LOST_DURING_JOIN,
              };
        setSnapshot({
            status,
            error,
            mediaState: INITIAL_MEDIA_STATE,
        });
    };

    /** Binds canonical room, chat, media, signaling, and disconnect events once */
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
                const currentParticipant = applyPendingParticipantMediaState(participant);
                setSnapshot({
                    participants: upsertParticipant({
                        participants: snapshot.participants,
                        participant: currentParticipant,
                    }),
                    messages: appendMessage({
                        messages: snapshot.messages,
                        message: systemMessage,
                    }),
                });
            }),
        });
        registerSocketListener({
            event: SOCKET_EVENTS.ROOM_PARTICIPANT_LEFT,
            listener: guarded(({ participantId, participants, systemMessage }) => {
                pendingParticipantMediaStates.delete(participantId);
                peerManager?.removePeer(participantId);
                clearPeerError(participantId);
                setSnapshot({
                    participants: Array.isArray(participants)
                        ? participants
                        : snapshot.participants.filter(({ id }) => id !== participantId),
                    messages: appendMessage({
                        messages: snapshot.messages,
                        message: systemMessage,
                    }),
                });
            }),
        });
        registerSocketListener({
            event: SOCKET_EVENTS.PARTICIPANT_MEDIA_UPDATED,
            listener: guarded(({ participantId, audioEnabled, videoEnabled }) => {
                const participant = snapshot.participants.find(({ id }) => id === participantId);
                const mediaState = { audioEnabled, videoEnabled };

                if (!participant) {
                    pendingParticipantMediaStates.set(participantId, mediaState);

                    return;
                }

                setSnapshot({
                    participants: upsertParticipant({
                        participants: snapshot.participants,
                        participant: { ...participant, ...mediaState },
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
            listener: () =>
                handleUnexpectedDisconnect({
                    disconnectedSocket: activeSocket,
                    attemptGeneration,
                }),
        });
    };

    /** Creates attempt-scoped media, socket, and WebRTC services with guarded callbacks */
    const createAttemptResources = (attemptGeneration) => {
        socket = socketFactory();
        const attemptSocket = socket;
        let attemptPeerManager = null;
        localMediaManager = localMediaFactory({
            onStateChange: (mediaState) => {
                if (isCurrentGeneration(attemptGeneration)) {
                    const participants = snapshot.selfParticipantId
                        ? snapshot.participants.map((participant) =>
                              participant.id === snapshot.selfParticipantId
                                  ? { ...participant, ...mediaState }
                                  : participant,
                          )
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

                try {
                    await replaceTrackAcrossPeers({
                        attemptPeerManager,
                        kind,
                        track: null,
                    });
                } catch (error) {
                    if (!isCurrentGeneration(attemptGeneration)) {
                        return;
                    }

                    reportNonFatalMediaError(error);
                }

                if (!isCurrentGeneration(attemptGeneration)) {
                    return;
                }

                await publishMediaStateSafely({ attemptSocket, attemptGeneration });
            },
        });
        const attemptMediaManager = localMediaManager;
        peerManager = peerManagerFactory({
            getLocalTrack: (kind) => attemptMediaManager.getTrack(kind),
            sendSignal: ({ event, payload }) =>
                sendAttemptSignal({
                    event,
                    payload,
                    attemptSocket,
                    attemptGeneration,
                }),
            onRemoteStream: () => {
                if (isCurrentGeneration(attemptGeneration)) {
                    setSnapshot({
                        remoteStreamsRevision: snapshot.remoteStreamsRevision + 1,
                    });
                }
            },
            onRemoteStreamRemoved: () => {
                if (isCurrentGeneration(attemptGeneration)) {
                    setSnapshot({
                        remoteStreamsRevision: snapshot.remoteStreamsRevision + 1,
                    });
                }
            },
            onPeerError: ({ participantId, message }) => {
                if (isCurrentGeneration(attemptGeneration)) {
                    setSnapshot({
                        peerErrors: { ...snapshot.peerErrors, [participantId]: message },
                    });
                }
            },
            onPeerRecovered: ({ participantId }) => {
                if (isCurrentGeneration(attemptGeneration)) {
                    clearPeerError(participantId);
                }
            },
        });
        attemptPeerManager = peerManager;
        bindSocketListeners(attemptGeneration);
    };

    /** Starts a fresh manual join attempt and offers only to existing participants */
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

        const isBusy = [ROOM_SESSION_STATUS.JOINING, ROOM_SESSION_STATUS.ACTIVE].includes(
            snapshot.status,
        );

        if (isBusy) {
            return createFailure({
                code: CLIENT_ERROR_CODE.INVALID_STATE,
                message: ROOM_SESSION_TEXT.JOIN_ALREADY_ACTIVE,
            });
        }

        const roomValidation = validateRoomId(roomId);
        const nameValidation = validateDisplayName(displayName);

        if (!roomValidation.isValid || !nameValidation.isValid) {
            const message = roomValidation.error ?? nameValidation.error;
            setSnapshot({
                status: ROOM_SESSION_STATUS.IDLE,
                error: {
                    code: CLIENT_ERROR_CODE.INVALID_INPUT,
                    message,
                },
            });

            return createFailure({ code: CLIENT_ERROR_CODE.INVALID_INPUT, message });
        }

        if (!webRtcSupportCheck()) {
            const error = {
                code: CLIENT_ERROR_CODE.UNSUPPORTED,
                message: ROOM_SESSION_TEXT.WEBRTC_UNSUPPORTED,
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
        pendingParticipantMediaStates.clear();

        try {
            createAttemptResources(attemptGeneration);
            const mediaResult = await localMediaManager.initialize();

            if (!isCurrentGeneration(attemptGeneration)) {
                return createFailure({
                    code: CLIENT_ERROR_CODE.INVALID_STATE,
                    message: ROOM_SESSION_TEXT.JOIN_CANCELLED,
                });
            }

            setSnapshot({
                mediaState: mediaResult.state,
                mediaWarnings: mediaResult.warnings,
                localStreamRevision: snapshot.localStreamRevision + 1,
            });
            const connectionResult = await waitForSocketConnection({ socket });

            if (!isCurrentGeneration(attemptGeneration)) {
                return createFailure({
                    code: CLIENT_ERROR_CODE.INVALID_STATE,
                    message: ROOM_SESSION_TEXT.JOIN_CANCELLED,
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
                    message: ROOM_SESSION_TEXT.JOIN_CANCELLED,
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
            const reconciledParticipants = participants.map(applyPendingParticipantMediaState);
            pendingParticipantMediaStates.clear();
            setSnapshot({
                status: ROOM_SESSION_STATUS.ACTIVE,
                error: null,
                selfParticipantId,
                participants: reconciledParticipants,
                messages,
            });
            const mediaPublishPromise = publishMediaStateSafely({
                attemptSocket: socket,
                attemptGeneration,
            });
            await Promise.allSettled(
                existingParticipants.map(({ id }) => peerManager.createOffer(id)),
            );
            await mediaPublishPromise;

            return joinResult;
        } catch {
            if (isCurrentGeneration(attemptGeneration)) {
                await cleanupResources();
                const error = {
                    code: CLIENT_ERROR_CODE.INTERNAL_ERROR,
                    message: ROOM_SESSION_TEXT.JOIN_FAILED,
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
                message: ROOM_SESSION_TEXT.JOIN_CANCELLED,
            });
        }
    };

    /** Toggles one local media kind, replaces stable senders, and broadcasts actual flags */
    const toggleMedia = async ({ kind }) => {
        if (snapshot.status !== ROOM_SESSION_STATUS.ACTIVE || !localMediaManager) {
            return createFailure({
                code: CLIENT_ERROR_CODE.INVALID_STATE,
                message: ROOM_SESSION_TEXT.MEDIA_ACTIVE_ONLY,
            });
        }

        const attemptGeneration = generation;
        const attemptSocket = socket;
        const attemptMediaManager = localMediaManager;
        const attemptPeerManager = peerManager;
        const track =
            kind === MEDIA_KIND.AUDIO
                ? await attemptMediaManager.toggleAudio()
                : await attemptMediaManager.toggleVideo();
        const isActiveAttempt =
            isCurrentGeneration(attemptGeneration) &&
            socket === attemptSocket &&
            localMediaManager === attemptMediaManager &&
            peerManager === attemptPeerManager;

        if (!isActiveAttempt) {
            return createFailure({
                code: CLIENT_ERROR_CODE.INVALID_STATE,
                message: ROOM_SESSION_TEXT.SESSION_ENDED,
            });
        }

        await replaceTrackAcrossPeers({ attemptPeerManager, kind, track });

        return publishMediaState({ attemptSocket, attemptGeneration });
    };

    /** Sends one validated plain-text chat message through the room server */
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
                message: ROOM_SESSION_TEXT.CHAT_ACTIVE_ONLY,
            });
        }

        return emitWithAcknowledgement({
            socket,
            event: SOCKET_EVENTS.CHAT_SEND,
            payload: { text: validation.value },
        });
    };

    /** Explicitly leaves the room and moves the controller to its final UI state */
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

    /** Cleans up an unmounted hook without publishing late state updates */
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
