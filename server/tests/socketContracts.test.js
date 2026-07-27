import { describe, expect, it } from 'vitest';
import { SOCKET_EVENTS as ClientSocketEvents } from '../../client/src/shared/api/socketEvents.js';
import {
    CHAT_MESSAGE_MAX_LENGTH as CLIENT_CHAT_MESSAGE_MAX_LENGTH,
    DISPLAY_NAME_MAX_LENGTH as CLIENT_DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_MIN_LENGTH as CLIENT_DISPLAY_NAME_MIN_LENGTH,
    ROOM_ID_MAX_LENGTH as CLIENT_ROOM_ID_MAX_LENGTH,
    ROOM_PARTICIPANT_LIMIT as CLIENT_ROOM_PARTICIPANT_LIMIT,
} from '../../client/src/shared/config/limits.js';
import { CLIENT_ERROR_CODE } from '../../client/src/shared/config/roomSession.js';
import {
    CHAT_MESSAGE_MAX_LENGTH,
    DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_MIN_LENGTH,
    ROOM_ID_MAX_LENGTH,
    ROOM_PARTICIPANT_LIMIT,
} from '../src/constants/appLimits.js';
import { SocketErrorCodes, SocketEvents } from '../src/constants/socketEvents.js';

describe('client and server Socket.io contracts', () => {
    it('uses identical public event names', () => {
        const {
            CONNECTION: connectionEvent,
            DISCONNECT: disconnectEvent,
            ...serverPublicEvents
        } = SocketEvents;

        expect(connectionEvent).toBe('connection');
        expect(disconnectEvent).toBe('disconnect');
        expect(serverPublicEvents).toEqual(ClientSocketEvents);
    });

    it('uses identical shared limits and client-visible error codes', () => {
        expect({
            displayName: {
                minimum: DISPLAY_NAME_MIN_LENGTH,
                maximum: DISPLAY_NAME_MAX_LENGTH,
            },
            chatMessage: CHAT_MESSAGE_MAX_LENGTH,
            roomId: ROOM_ID_MAX_LENGTH,
            participants: ROOM_PARTICIPANT_LIMIT,
        }).toEqual({
            displayName: {
                minimum: CLIENT_DISPLAY_NAME_MIN_LENGTH,
                maximum: CLIENT_DISPLAY_NAME_MAX_LENGTH,
            },
            chatMessage: CLIENT_CHAT_MESSAGE_MAX_LENGTH,
            roomId: CLIENT_ROOM_ID_MAX_LENGTH,
            participants: CLIENT_ROOM_PARTICIPANT_LIMIT,
        });
        expect(SocketErrorCodes.ROOM_FULL).toBe(CLIENT_ERROR_CODE.ROOM_FULL);
        expect(SocketErrorCodes.INTERNAL_ERROR).toBe(CLIENT_ERROR_CODE.INTERNAL_ERROR);
    });
});

