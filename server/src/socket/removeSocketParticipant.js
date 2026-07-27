import { SocketEvents } from '../constants/socketEvents.js';

const SOCKET_ROOM_PREFIX = 'video-chat-room:';

/** Builds an isolated Socket.io room name from a public room identifier */
export const getSocketRoomName = (roomId) => {
    return `${SOCKET_ROOM_PREFIX}${roomId}`;
};

/** Removes a socket participant once and notifies the remaining room members */
export const removeSocketParticipant = async ({
    socketServer,
    socket,
    roomService,
    logger = console,
}) => {
    const removalResult = roomService.removeParticipant(socket.id);

    if (!removalResult.removed) {
        return { removed: false };
    }

    const socketRoomName = getSocketRoomName(removalResult.roomId);
    let socketLeaveFailed = false;

    try {
        await socket.leave(socketRoomName);
    } catch (error) {
        socketLeaveFailed = true;
        logger.warn('Не удалось покинуть внутреннюю Socket.io-комнату', {
            message: error instanceof Error ? error.message : 'Неизвестная ошибка',
        });
    }

    socketServer.to(socketRoomName).emit(SocketEvents.ROOM_PARTICIPANT_LEFT, {
        participantId: socket.id,
        participants: removalResult.participants,
        systemMessage: removalResult.systemMessage,
    });

    return {
        ...removalResult,
        socketLeaveFailed,
    };
};

