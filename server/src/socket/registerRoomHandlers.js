import { SocketErrorCodes, SocketErrorMessages, SocketEvents } from '../constants/socketEvents.js';
import {
    SessionDescriptionTypes,
    validateChatPayload,
    validateIceCandidatePayload,
    validateJoinPayload,
    validateLeavePayload,
    validateMediaUpdatePayload,
    validateSessionDescriptionPayload,
} from '../validation/payloadValidators.js';
import { getSocketRoomName, removeSocketParticipant } from './removeSocketParticipant.js';

const SocketRoomLifecycleState = Object.freeze({
    IDLE: 'idle',
    JOINING: 'joining',
    ACTIVE: 'active',
    LEAVING: 'leaving',
});

/** Creates a successful acknowledgement */
const createSuccessAcknowledgement = (data = null) => {
    if (data === null) {
        return { ok: true };
    }

    return { ok: true, data };
};

/** Creates a safe failed acknowledgement from an error code */
const createErrorAcknowledgement = ({ errorCode, message = null }) => {
    return {
        ok: false,
        error: {
            code: errorCode,
            message:
                message ?? SocketErrorMessages[errorCode] ?? SocketErrorMessages.INTERNAL_ERROR,
        },
    };
};

/** Sends an acknowledgement when the client supplied a callback */
const sendAcknowledgement = ({ acknowledge, response }) => {
    if (typeof acknowledge !== 'function') {
        return;
    }

    acknowledge(response);
};

/** Sends a validator error without exposing internal details */
const sendValidationFailure = ({ acknowledge, validationResult }) => {
    sendAcknowledgement({
        acknowledge,
        response: createErrorAcknowledgement({
            errorCode: validationResult.errorCode,
            message: validationResult.message,
        }),
    });
};

/** Allows room actions only after the Socket.io room join has completed */
const requireActiveRoomParticipant = ({ socket, acknowledge }) => {
    const isActive = socket.data.roomLifecycleState === SocketRoomLifecycleState.ACTIVE;

    if (isActive) {
        return true;
    }

    sendAcknowledgement({
        acknowledge,
        response: createErrorAcknowledgement({
            errorCode: SocketErrorCodes.NOT_JOINED,
        }),
    });

    return false;
};

/** Rolls back one pending room join without creating a public leave event */
const rollbackPendingRoomJoin = ({ socket, roomService }) => {
    const pendingRoomJoin = socket.data.pendingRoomJoin;
    socket.data.pendingRoomJoin = null;

    if (!pendingRoomJoin) {
        return null;
    }

    roomService.rollbackJoin({
        participantId: socket.id,
        systemMessageId: pendingRoomJoin.systemMessageId,
    });

    return pendingRoomJoin;
};

/** Leaves the internal room for a cancelled pending join */
const leavePendingSocketRoom = async ({ socket, pendingRoomJoin, logger }) => {
    if (!pendingRoomJoin) {
        return false;
    }

    try {
        await socket.leave(getSocketRoomName(pendingRoomJoin.roomId));

        return false;
    } catch (error) {
        logger.warn('Failed to roll back pending Socket.IO room join', {
            message: error instanceof Error ? error.message : 'Unknown error',
        });

        return true;
    }
};

/** Keeps the socket non-joinable until a failed adapter cleanup disconnects it */
const scheduleForcedSocketDisconnect = (socket) => {
    socket.data.roomLifecycleState = SocketRoomLifecycleState.LEAVING;

    if (socket.data.forceDisconnectPending) {
        return;
    }

    socket.data.forceDisconnectPending = true;
    setImmediate(() => socket.disconnect(true));
};

/** Logs an internal handler error without logging incoming sensitive payloads */
const handleInternalError = ({ error, eventName, acknowledge, logger }) => {
    logger.error('Socket.IO handler error', {
        eventName,
        message: error instanceof Error ? error.message : 'Unknown error',
    });
    sendAcknowledgement({
        acknowledge,
        response: createErrorAcknowledgement({
            errorCode: SocketErrorCodes.INTERNAL_ERROR,
        }),
    });
};

/** Registers a handler with consistent synchronous and asynchronous error handling */
const registerEventHandler = ({ socket, eventName, handler, logger }) => {
    socket.on(eventName, (payload, acknowledge) => {
        try {
            const handlerResult = handler({ payload, acknowledge });
            Promise.resolve(handlerResult).catch((error) => {
                handleInternalError({ error, eventName, acknowledge, logger });
            });
        } catch (error) {
            handleInternalError({ error, eventName, acknowledge, logger });
        }
    });
};

/** Handles validated room admission and notifies only existing participants */
const createJoinHandler = ({ socket, roomService, logger }) => {
    return async ({ payload, acknowledge }) => {
        const validationResult = validateJoinPayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        const canStartJoin = socket.data.roomLifecycleState === SocketRoomLifecycleState.IDLE;

        if (!canStartJoin) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: SocketErrorCodes.ALREADY_JOINED,
                }),
            });

            return;
        }

        socket.data.roomLifecycleState = SocketRoomLifecycleState.JOINING;
        socket.data.pendingRoomJoin = null;

        const joinResult = roomService.joinRoom({
            ...validationResult.value,
            participantId: socket.id,
        });

        if (!joinResult.ok) {
            socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: joinResult.errorCode,
                }),
            });

            return;
        }

        socket.data.pendingRoomJoin = {
            roomId: joinResult.roomId,
            systemMessageId: joinResult.systemMessage.id,
        };

        const socketRoomName = getSocketRoomName(joinResult.roomId);

        try {
            await socket.join(socketRoomName);
        } catch (error) {
            const isCurrentJoin =
                socket.data.roomLifecycleState === SocketRoomLifecycleState.JOINING;
            rollbackPendingRoomJoin({ socket, roomService });

            if (isCurrentJoin) {
                socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;

                throw error;
            }

            if (socket.connected) {
                if (!socket.data.forceDisconnectPending) {
                    socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
                }

                sendAcknowledgement({
                    acknowledge,
                    response: createErrorAcknowledgement({
                        errorCode: SocketErrorCodes.NOT_JOINED,
                    }),
                });
            }

            return;
        }

        const isCurrentJoin =
            socket.connected && socket.data.roomLifecycleState === SocketRoomLifecycleState.JOINING;

        if (!isCurrentJoin) {
            rollbackPendingRoomJoin({ socket, roomService });
            const socketLeaveFailed = await leavePendingSocketRoom({
                socket,
                pendingRoomJoin: { roomId: joinResult.roomId },
                logger,
            });
            const shouldDisconnect = socketLeaveFailed && socket.connected;

            if (shouldDisconnect) {
                scheduleForcedSocketDisconnect(socket);
            } else if (socket.connected && !socket.data.forceDisconnectPending) {
                socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
            }

            if (socket.connected) {
                sendAcknowledgement({
                    acknowledge,
                    response: createErrorAcknowledgement({
                        errorCode: SocketErrorCodes.NOT_JOINED,
                    }),
                });
            }

            return;
        }

        const joinSnapshot = roomService.getJoinSnapshot(socket.id);

        if (!joinSnapshot) {
            const pendingRoomJoin = rollbackPendingRoomJoin({ socket, roomService });
            const socketLeaveFailed = await leavePendingSocketRoom({
                socket,
                pendingRoomJoin,
                logger,
            });
            const shouldDisconnect = socketLeaveFailed && socket.connected;

            if (shouldDisconnect) {
                scheduleForcedSocketDisconnect(socket);
            } else if (socket.connected) {
                socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
            }

            if (socket.connected) {
                sendAcknowledgement({
                    acknowledge,
                    response: createErrorAcknowledgement({
                        errorCode: SocketErrorCodes.NOT_JOINED,
                    }),
                });
            }

            return;
        }

        socket.data.pendingRoomJoin = null;
        socket.data.forceDisconnectPending = false;
        socket.data.roomLifecycleState = SocketRoomLifecycleState.ACTIVE;

        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement({
                selfParticipantId: socket.id,
                existingParticipants: joinSnapshot.existingParticipants,
                participants: joinSnapshot.participants,
                messages: joinSnapshot.messages,
            }),
        });
        socket.to(socketRoomName).emit(SocketEvents.ROOM_PARTICIPANT_JOINED, {
            participant: joinResult.participant,
            systemMessage: joinResult.systemMessage,
        });
    };
};

/** Handles an idempotent explicit leave */
const createLeaveHandler = ({ socketServer, socket, roomService, logger }) => {
    return async ({ payload, acknowledge }) => {
        const validationResult = validateLeavePayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        if (socket.data.roomLifecycleState === SocketRoomLifecycleState.LEAVING) {
            sendAcknowledgement({
                acknowledge,
                response: createSuccessAcknowledgement(),
            });

            return;
        }

        const wasJoining = socket.data.roomLifecycleState === SocketRoomLifecycleState.JOINING;
        socket.data.roomLifecycleState = SocketRoomLifecycleState.LEAVING;
        let removalResult;

        if (wasJoining) {
            const pendingRoomJoin = rollbackPendingRoomJoin({ socket, roomService });
            const socketLeaveFailed = await leavePendingSocketRoom({
                socket,
                pendingRoomJoin,
                logger,
            });
            removalResult = { removed: Boolean(pendingRoomJoin), socketLeaveFailed };
        } else {
            try {
                removalResult = await removeSocketParticipant({
                    socketServer,
                    socket,
                    roomService,
                    logger,
                });
            } catch (error) {
                socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;

                throw error;
            }
        }

        const shouldDisconnect = removalResult.socketLeaveFailed && socket.connected;
        const shouldRemainLeaving = wasJoining || shouldDisconnect;
        socket.data.roomLifecycleState = shouldRemainLeaving
            ? SocketRoomLifecycleState.LEAVING
            : SocketRoomLifecycleState.IDLE;
        socket.data.forceDisconnectPending = false;
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement(),
        });

        if (shouldDisconnect) {
            scheduleForcedSocketDisconnect(socket);
        }
    };
};

/** Handles a validated server-authored chat message */
const createChatHandler = ({ socketServer, socket, roomService }) => {
    return ({ payload, acknowledge }) => {
        const validationResult = validateChatPayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        if (!requireActiveRoomParticipant({ socket, acknowledge })) {
            return;
        }

        const messageResult = roomService.addUserMessage({
            participantId: socket.id,
            text: validationResult.value.text,
        });

        if (!messageResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: messageResult.errorCode,
                }),
            });

            return;
        }

        socketServer.to(getSocketRoomName(messageResult.roomId)).emit(SocketEvents.CHAT_MESSAGE, {
            message: messageResult.message,
        });
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement({
                message: messageResult.message,
            }),
        });
    };
};

/** Handles a complete canonical participant media-state update */
const createMediaUpdateHandler = ({ socket, roomService }) => {
    return ({ payload, acknowledge }) => {
        const validationResult = validateMediaUpdatePayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        if (!requireActiveRoomParticipant({ socket, acknowledge })) {
            return;
        }

        const updateResult = roomService.updateParticipantMedia({
            participantId: socket.id,
            ...validationResult.value,
        });

        if (!updateResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: updateResult.errorCode,
                }),
            });

            return;
        }

        const { id: participantId, audioEnabled, videoEnabled } = updateResult.participant;
        socket
            .to(getSocketRoomName(updateResult.roomId))
            .emit(SocketEvents.PARTICIPANT_MEDIA_UPDATED, {
                participantId,
                audioEnabled,
                videoEnabled,
            });
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement(),
        });
    };
};

/** Relays a validated offer or answer to a same-room target */
const createSessionDescriptionHandler = ({
    socketServer,
    socket,
    roomService,
    expectedType,
    eventName,
}) => {
    return ({ payload, acknowledge }) => {
        const validationResult = validateSessionDescriptionPayload({
            payload,
            expectedType,
        });

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        if (!requireActiveRoomParticipant({ socket, acknowledge })) {
            return;
        }

        const targetResult = roomService.findSignalingTarget({
            sourceParticipantId: socket.id,
            targetParticipantId: validationResult.value.targetParticipantId,
        });

        if (!targetResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: targetResult.errorCode,
                }),
            });

            return;
        }

        socketServer.to(targetResult.targetParticipantId).emit(eventName, {
            sourceParticipantId: socket.id,
            description: validationResult.value.description,
        });
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement(),
        });
    };
};

/** Relays a validated ICE candidate to a same-room target */
const createIceCandidateHandler = ({ socketServer, socket, roomService }) => {
    return ({ payload, acknowledge }) => {
        const validationResult = validateIceCandidatePayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        if (!requireActiveRoomParticipant({ socket, acknowledge })) {
            return;
        }

        const targetResult = roomService.findSignalingTarget({
            sourceParticipantId: socket.id,
            targetParticipantId: validationResult.value.targetParticipantId,
        });

        if (!targetResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({
                    errorCode: targetResult.errorCode,
                }),
            });

            return;
        }

        socketServer.to(targetResult.targetParticipantId).emit(SocketEvents.WEBRTC_ICE_CANDIDATE, {
            sourceParticipantId: socket.id,
            candidate: validationResult.value.candidate,
        });
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement(),
        });
    };
};

/** Registers the complete lifecycle for one Socket.io connection */
export const registerRoomHandlers = ({ socketServer, socket, roomService, logger = console }) => {
    socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
    socket.data.pendingRoomJoin = null;
    socket.data.forceDisconnectPending = false;
    const sharedRegistrationOptions = { socket, logger };
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.ROOM_JOIN,
        handler: createJoinHandler({ socket, roomService, logger }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.ROOM_LEAVE,
        handler: createLeaveHandler({ socketServer, socket, roomService, logger }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.CHAT_SEND,
        handler: createChatHandler({ socketServer, socket, roomService }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATE,
        handler: createMediaUpdateHandler({ socket, roomService }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.WEBRTC_OFFER,
        handler: createSessionDescriptionHandler({
            socketServer,
            socket,
            roomService,
            expectedType: SessionDescriptionTypes.OFFER,
            eventName: SocketEvents.WEBRTC_OFFER,
        }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.WEBRTC_ANSWER,
        handler: createSessionDescriptionHandler({
            socketServer,
            socket,
            roomService,
            expectedType: SessionDescriptionTypes.ANSWER,
            eventName: SocketEvents.WEBRTC_ANSWER,
        }),
    });
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.WEBRTC_ICE_CANDIDATE,
        handler: createIceCandidateHandler({ socketServer, socket, roomService }),
    });

    socket.on(SocketEvents.DISCONNECT, async () => {
        const wasJoining = socket.data.roomLifecycleState === SocketRoomLifecycleState.JOINING;
        socket.data.roomLifecycleState = SocketRoomLifecycleState.LEAVING;
        const pendingRoomJoin = wasJoining
            ? rollbackPendingRoomJoin({ socket, roomService })
            : null;

        try {
            if (wasJoining) {
                await leavePendingSocketRoom({ socket, pendingRoomJoin, logger });
            } else {
                await removeSocketParticipant({
                    socketServer,
                    socket,
                    roomService,
                    logger,
                });
            }
        } catch (error) {
            logger.error('Failed to remove disconnected participant', {
                message: error instanceof Error ? error.message : 'Unknown error',
            });
        } finally {
            socket.data.roomLifecycleState = SocketRoomLifecycleState.IDLE;
            socket.data.forceDisconnectPending = false;
        }
    });
};
