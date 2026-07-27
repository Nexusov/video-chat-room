import { ROOM_PARTICIPANT_LIMIT } from '../constants/appLimits.js';
import { SocketErrorCodes } from '../constants/socketEvents.js';

const USER_MESSAGE_KIND = 'user';
const SYSTEM_MESSAGE_KIND = 'system';

/** Creates a detached participant value for external consumers */
const cloneParticipant = (participant) => {
    return { ...participant };
};

/** Creates a detached message value for external consumers */
const cloneMessage = (message) => {
    return { ...message };
};

/** Returns the participants in insertion order */
const getParticipants = (room) => {
    return Array.from(room.participants.values(), cloneParticipant);
};

/** Returns chronological user and system history */
const getMessages = (room) => {
    return [...room.userMessages, ...room.systemMessages]
        .sort((firstMessage, secondMessage) => firstMessage.sequence - secondMessage.sequence)
        .map(cloneMessage);
};

/** Creates the next unique room-scoped message identity */
const getNextMessageIdentity = (room) => {
    const sequence = room.nextMessageSequence;
    room.nextMessageSequence += 1;

    return {
        id: `${room.id}:${sequence}`,
        sequence,
    };
};

/** Creates an in-memory room with separate message histories */
const createRoom = (roomId) => {
    return {
        id: roomId,
        participants: new Map(),
        userMessages: [],
        systemMessages: [],
        nextMessageSequence: 1,
    };
};

/** Creates an in-memory service for room membership and history */
export const createRoomService = ({ now = Date.now } = {}) => {
    const rooms = new Map();
    const participantRoomIds = new Map();

    /** Adds a canonical system message to a room */
    const addSystemMessage = ({ room, text }) => {
        const message = {
            ...getNextMessageIdentity(room),
            kind: SYSTEM_MESSAGE_KIND,
            text,
            createdAt: now(),
        };
        room.systemMessages.push(message);

        return cloneMessage(message);
    };

    /** Atomically checks room capacity and inserts one participant */
    const joinRoom = ({ roomId, participantId, displayName, audioEnabled, videoEnabled }) => {
        if (participantRoomIds.has(participantId)) {
            return { ok: false, errorCode: SocketErrorCodes.ALREADY_JOINED };
        }

        const existingRoom = rooms.get(roomId);
        const room = existingRoom ?? createRoom(roomId);

        if (room.participants.size >= ROOM_PARTICIPANT_LIMIT) {
            return { ok: false, errorCode: SocketErrorCodes.ROOM_FULL };
        }

        const existingParticipants = getParticipants(room);
        const participant = {
            id: participantId,
            displayName,
            audioEnabled,
            videoEnabled,
        };

        if (!existingRoom) {
            rooms.set(roomId, room);
        }

        room.participants.set(participantId, participant);
        participantRoomIds.set(participantId, roomId);

        const systemMessage = addSystemMessage({
            room,
            text: `${displayName} присоединился к комнате`,
        });

        return {
            ok: true,
            roomId,
            participant: cloneParticipant(participant),
            existingParticipants,
            participants: getParticipants(room),
            messages: getMessages(room),
            systemMessage,
        };
    };

    /** Removes a participant exactly once and deletes an empty room */
    const removeParticipant = (participantId) => {
        const roomId = participantRoomIds.get(participantId);

        if (!roomId) {
            return { removed: false };
        }

        participantRoomIds.delete(participantId);

        const room = rooms.get(roomId);
        const participant = room?.participants.get(participantId);

        if (!room || !participant) {
            return { removed: false };
        }

        room.participants.delete(participantId);

        const systemMessage = addSystemMessage({
            room,
            text: `${participant.displayName} вышел из комнаты`,
        });
        const participants = getParticipants(room);

        if (!room.participants.size) {
            rooms.delete(roomId);
        }

        return {
            removed: true,
            roomId,
            participant: cloneParticipant(participant),
            participants,
            systemMessage,
        };
    };

    /** Rolls back an unannounced join without creating a false leave message */
    const rollbackJoin = ({ participantId, systemMessageId }) => {
        const roomId = participantRoomIds.get(participantId);
        const room = roomId ? rooms.get(roomId) : null;

        if (!roomId || !room || !room.participants.has(participantId)) {
            return false;
        }

        participantRoomIds.delete(participantId);
        room.participants.delete(participantId);

        const systemMessageIndex = room.systemMessages.findIndex(
            ({ id }) => id === systemMessageId,
        );

        if (systemMessageIndex >= 0) {
            room.systemMessages.splice(systemMessageIndex, 1);
        }

        if (!room.participants.size) {
            rooms.delete(roomId);
        }

        return true;
    };

    /** Updates both canonical media flags for a joined participant */
    const updateParticipantMedia = ({ participantId, audioEnabled, videoEnabled }) => {
        const roomId = participantRoomIds.get(participantId);
        const room = roomId ? rooms.get(roomId) : null;
        const participant = room?.participants.get(participantId);

        if (!roomId || !room || !participant) {
            return { ok: false, errorCode: SocketErrorCodes.NOT_JOINED };
        }

        participant.audioEnabled = audioEnabled;
        participant.videoEnabled = videoEnabled;

        return {
            ok: true,
            roomId,
            participant: cloneParticipant(participant),
        };
    };

    /** Adds a server-authored user message to the sender's room */
    const addUserMessage = ({ participantId, text }) => {
        const roomId = participantRoomIds.get(participantId);
        const room = roomId ? rooms.get(roomId) : null;
        const participant = room?.participants.get(participantId);

        if (!roomId || !room || !participant) {
            return { ok: false, errorCode: SocketErrorCodes.NOT_JOINED };
        }

        const message = {
            ...getNextMessageIdentity(room),
            kind: USER_MESSAGE_KIND,
            senderName: participant.displayName,
            text,
            createdAt: now(),
        };
        room.userMessages.push(message);

        return {
            ok: true,
            roomId,
            message: cloneMessage(message),
        };
    };

    /** Resolves a signaling target and enforces same-room membership */
    const findSignalingTarget = ({ sourceParticipantId, targetParticipantId }) => {
        const sourceRoomId = participantRoomIds.get(sourceParticipantId);

        if (!sourceRoomId) {
            return { ok: false, errorCode: SocketErrorCodes.NOT_JOINED };
        }

        const targetRoomId = participantRoomIds.get(targetParticipantId);

        if (!targetRoomId || sourceParticipantId === targetParticipantId) {
            return { ok: false, errorCode: SocketErrorCodes.TARGET_NOT_FOUND };
        }

        if (sourceRoomId !== targetRoomId) {
            return { ok: false, errorCode: SocketErrorCodes.CROSS_ROOM_SIGNALING };
        }

        return {
            ok: true,
            roomId: sourceRoomId,
            targetParticipantId,
        };
    };

    /** Returns a detached room snapshot for tests and diagnostics */
    const getRoomSnapshot = (roomId) => {
        const room = rooms.get(roomId);

        if (!room) {
            return null;
        }

        return {
            id: room.id,
            participants: getParticipants(room),
            userMessages: room.userMessages.map(cloneMessage),
            systemMessages: room.systemMessages.map(cloneMessage),
            messages: getMessages(room),
            nextMessageSequence: room.nextMessageSequence,
        };
    };

    /** Returns the number of currently active rooms */
    const getRoomCount = () => {
        return rooms.size;
    };

    /** Returns the canonical room identifier for a participant */
    const getParticipantRoomId = (participantId) => {
        return participantRoomIds.get(participantId) ?? null;
    };

    return {
        joinRoom,
        rollbackJoin,
        removeParticipant,
        updateParticipantMedia,
        addUserMessage,
        findSignalingTarget,
        getRoomSnapshot,
        getRoomCount,
        getParticipantRoomId,
    };
};

