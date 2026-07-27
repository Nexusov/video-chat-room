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

/** Logs an internal handler error without logging incoming sensitive payloads */
const handleInternalError = ({ error, eventName, acknowledge, logger }) => {
    logger.error('Ошибка обработчика Socket.io', {
        eventName,
        message: error instanceof Error ? error.message : 'Неизвестная ошибка',
    });
    sendAcknowledgement({
        acknowledge,
        response: createErrorAcknowledgement({ errorCode: SocketErrorCodes.INTERNAL_ERROR }),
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
const createJoinHandler = ({ socket, roomService }) => {
    return async ({ payload, acknowledge }) => {
        const validationResult = validateJoinPayload(payload);

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        const joinResult = roomService.joinRoom({
            ...validationResult.value,
            participantId: socket.id,
        });

        if (!joinResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({ errorCode: joinResult.errorCode }),
            });

            return;
        }

        const socketRoomName = getSocketRoomName(joinResult.roomId);

        try {
            await socket.join(socketRoomName);
        } catch (error) {
            roomService.rollbackJoin({
                participantId: socket.id,
                systemMessageId: joinResult.systemMessage.id,
            });

            throw error;
        }

        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement({
                selfParticipantId: socket.id,
                existingParticipants: joinResult.existingParticipants,
                participants: joinResult.participants,
                messages: joinResult.messages,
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

        const removalResult = await removeSocketParticipant({
            socketServer,
            socket,
            roomService,
            logger,
        });
        sendAcknowledgement({ acknowledge, response: createSuccessAcknowledgement() });

        if (removalResult.socketLeaveFailed && socket.connected) {
            setImmediate(() => socket.disconnect(true));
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

        const messageResult = roomService.addUserMessage({
            participantId: socket.id,
            text: validationResult.value.text,
        });

        if (!messageResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({ errorCode: messageResult.errorCode }),
            });

            return;
        }

        socketServer.to(getSocketRoomName(messageResult.roomId)).emit(SocketEvents.CHAT_MESSAGE, {
            message: messageResult.message,
        });
        sendAcknowledgement({
            acknowledge,
            response: createSuccessAcknowledgement({ message: messageResult.message }),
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

        const updateResult = roomService.updateParticipantMedia({
            participantId: socket.id,
            ...validationResult.value,
        });

        if (!updateResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({ errorCode: updateResult.errorCode }),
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
        sendAcknowledgement({ acknowledge, response: createSuccessAcknowledgement() });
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
        const validationResult = validateSessionDescriptionPayload({ payload, expectedType });

        if (!validationResult.ok) {
            sendValidationFailure({ acknowledge, validationResult });

            return;
        }

        const targetResult = roomService.findSignalingTarget({
            sourceParticipantId: socket.id,
            targetParticipantId: validationResult.value.targetParticipantId,
        });

        if (!targetResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({ errorCode: targetResult.errorCode }),
            });

            return;
        }

        socketServer.to(targetResult.targetParticipantId).emit(eventName, {
            sourceParticipantId: socket.id,
            description: validationResult.value.description,
        });
        sendAcknowledgement({ acknowledge, response: createSuccessAcknowledgement() });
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

        const targetResult = roomService.findSignalingTarget({
            sourceParticipantId: socket.id,
            targetParticipantId: validationResult.value.targetParticipantId,
        });

        if (!targetResult.ok) {
            sendAcknowledgement({
                acknowledge,
                response: createErrorAcknowledgement({ errorCode: targetResult.errorCode }),
            });

            return;
        }

        socketServer.to(targetResult.targetParticipantId).emit(SocketEvents.WEBRTC_ICE_CANDIDATE, {
            sourceParticipantId: socket.id,
            candidate: validationResult.value.candidate,
        });
        sendAcknowledgement({ acknowledge, response: createSuccessAcknowledgement() });
    };
};

/** Registers the complete lifecycle for one Socket.io connection */
export const registerRoomHandlers = ({ socketServer, socket, roomService, logger = console }) => {
    const sharedRegistrationOptions = { socket, logger };
    registerEventHandler({
        ...sharedRegistrationOptions,
        eventName: SocketEvents.ROOM_JOIN,
        handler: createJoinHandler({ socket, roomService }),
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

    socket.on(SocketEvents.DISCONNECT, () => {
        void removeSocketParticipant({ socketServer, socket, roomService, logger }).catch(
            (error) => {
                logger.error('Ошибка удаления отключившегося участника', {
                    message: error instanceof Error ? error.message : 'Неизвестная ошибка',
                });
            },
        );
    });
};

