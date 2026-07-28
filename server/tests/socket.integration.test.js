import { io as createSocketClient } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    SESSION_DESCRIPTION_MAX_LENGTH,
    SOCKET_MAX_HTTP_BUFFER_SIZE_BYTES,
} from '../src/constants/appLimits.js';
import { SocketErrorCodes, SocketEvents } from '../src/constants/socketEvents.js';
import { createServer } from '../src/createServer.js';

const TEST_HOST = '127.0.0.1';
const CLIENT_CONNECT_EVENT = 'connect';
const RANDOM_PORT = 0;
const ROOM_CAPACITY = 4;
const EVENT_SETTLE_DELAY_MS = 40;

const silentLogger = {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
};

/** Waits for one named Socket.io event */
const waitForEvent = ({ socket, eventName }) => {
    return new Promise((resolve) => {
        socket.once(eventName, resolve);
    });
};

/** Emits an event and resolves its acknowledgement */
const emitWithAcknowledgement = ({ socket, eventName, payload }) => {
    return new Promise((resolve) => {
        socket.emit(eventName, payload, resolve);
    });
};

/** Creates a short delay for asserting that duplicate events were not emitted */
const settleEvents = () => {
    return new Promise((resolve) => {
        setTimeout(resolve, EVENT_SETTLE_DELAY_MS);
    });
};

/** Creates a canonical valid room join payload */
const createJoinPayload = ({ roomId = 'room-1', displayName = 'Алекс' } = {}) => {
    return {
        roomId,
        displayName,
        audioEnabled: true,
        videoEnabled: true,
    };
};

describe('Socket.io room integration', () => {
    let server;
    let serverUrl;
    let connectedSockets;

    /** Connects a real non-reconnecting Socket.io client */
    const connectClient = async () => {
        const socket = createSocketClient(serverUrl, {
            transports: ['websocket'],
            forceNew: true,
            reconnection: false,
        });
        connectedSockets.push(socket);
        await waitForEvent({ socket, eventName: CLIENT_CONNECT_EVENT });

        return socket;
    };

    /** Joins a client and returns the room acknowledgement */
    const joinClient = ({ socket, roomId = 'room-1', displayName = 'Алекс' }) => {
        return emitWithAcknowledgement({
            socket,
            eventName: SocketEvents.ROOM_JOIN,
            payload: createJoinPayload({ roomId, displayName }),
        });
    };

    beforeEach(async () => {
        connectedSockets = [];
        server = createServer({ logger: silentLogger });
        const address = await server.start({ port: RANDOM_PORT, host: TEST_HOST });
        serverUrl = `http://${TEST_HOST}:${address.port}`;
    });

    afterEach(async () => {
        for (const socket of connectedSockets) {
            socket.disconnect();
        }

        await server.stop();
        vi.clearAllMocks();
    });

    it('joins successfully with canonical participant identity', async () => {
        const socket = await connectClient();
        const acknowledgement = await joinClient({
            socket,
            displayName: ' Алекс ',
        });

        expect(acknowledgement.ok).toBe(true);
        expect(acknowledgement.data.selfParticipantId).toBe(socket.id);
        expect(acknowledgement.data.participants).toEqual([
            {
                id: socket.id,
                displayName: 'Алекс',
                audioEnabled: true,
                videoEnabled: true,
            },
        ]);
    });

    it('rejects a one-character display name at the Socket.io boundary', async () => {
        const socket = await connectClient();
        const acknowledgement = await joinClient({ socket, displayName: 'A' });

        expect(acknowledgement.error.code).toBe(SocketErrorCodes.VALIDATION_ERROR);
        expect(server.roomService.getRoomCount()).toBe(0);
    });

    it.each([
        {
            eventName: SocketEvents.CHAT_SEND,
            payload: { text: 'Сообщение' },
        },
        {
            eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATE,
            payload: { audioEnabled: false, videoEnabled: false },
        },
        {
            eventName: SocketEvents.WEBRTC_OFFER,
            payload: {
                targetParticipantId: 'target-participant',
                description: { type: 'offer', sdp: 'valid-offer' },
            },
        },
        {
            eventName: SocketEvents.WEBRTC_ANSWER,
            payload: {
                targetParticipantId: 'target-participant',
                description: { type: 'answer', sdp: 'valid-answer' },
            },
        },
        {
            eventName: SocketEvents.WEBRTC_ICE_CANDIDATE,
            payload: {
                targetParticipantId: 'target-participant',
                candidate: { candidate: 'candidate' },
            },
        },
    ])('rejects $eventName before room join with NOT_JOINED', async ({ eventName, payload }) => {
        const socket = await connectClient();

        const acknowledgement = await emitWithAcknowledgement({
            socket,
            eventName,
            payload,
        });

        expect(acknowledgement.error.code).toBe(SocketErrorCodes.NOT_JOINED);
    });

    it('handles explicit leave before room join idempotently', async () => {
        const socket = await connectClient();

        const firstAcknowledgement = await emitWithAcknowledgement({
            socket,
            eventName: SocketEvents.ROOM_LEAVE,
            payload: {},
        });
        const secondAcknowledgement = await emitWithAcknowledgement({
            socket,
            eventName: SocketEvents.ROOM_LEAVE,
            payload: {},
        });

        expect(firstAcknowledgement).toEqual({ ok: true });
        expect(secondAcknowledgement).toEqual({ ok: true });
        expect(server.roomService.getRoomCount()).toBe(0);
    });

    it('rejects joining a second room before explicit leave', async () => {
        const socket = await connectClient();
        await joinClient({ socket, roomId: 'first-room', displayName: 'Алекс' });

        const secondJoin = await joinClient({
            socket,
            roomId: 'second-room',
            displayName: 'Алекс',
        });

        expect(secondJoin.error.code).toBe(SocketErrorCodes.ALREADY_JOINED);
        expect(server.roomService.getRoomSnapshot('first-room').participants).toHaveLength(1);
        expect(server.roomService.getRoomSnapshot('second-room')).toBeNull();
    });

    it('returns the participant list and complete existing history on join', async () => {
        const firstSocket = await connectClient();
        await joinClient({
            firstSocket,
            socket: firstSocket,
            displayName: 'Алекс',
        });
        await emitWithAcknowledgement({
            socket: firstSocket,
            eventName: SocketEvents.CHAT_SEND,
            payload: { text: 'Сообщение до входа' },
        });
        const secondSocket = await connectClient();
        const secondJoin = await joinClient({
            socket: secondSocket,
            displayName: 'Мария',
        });

        expect(secondJoin.data.existingParticipants).toHaveLength(1);
        expect(secondJoin.data.participants).toHaveLength(2);
        expect(secondJoin.data.messages.map(({ kind }) => kind)).toEqual([
            'system',
            'user',
            'system',
        ]);
        expect(secondJoin.data.messages[1].text).toBe('Сообщение до входа');
    });

    it('returns the latest existing participant media state on join', async () => {
        const firstSocket = await connectClient();
        await joinClient({ socket: firstSocket, displayName: 'Источник' });
        await emitWithAcknowledgement({
            socket: firstSocket,
            eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATE,
            payload: { audioEnabled: true, videoEnabled: false },
        });
        const secondSocket = await connectClient();
        const secondJoin = await joinClient({
            socket: secondSocket,
            displayName: 'Получатель',
        });
        const existingParticipant = secondJoin.data.existingParticipants.find(
            ({ id }) => id === firstSocket.id,
        );
        const listedParticipant = secondJoin.data.participants.find(
            ({ id }) => id === firstSocket.id,
        );

        expect(existingParticipant.videoEnabled).toBe(false);
        expect(listedParticipant.videoEnabled).toBe(false);
    });

    it('rejects the fifth participant with ROOM_FULL', async () => {
        for (
            let participantNumber = 1;
            participantNumber <= ROOM_CAPACITY;
            participantNumber += 1
        ) {
            const socket = await connectClient();
            const acknowledgement = await joinClient({
                socket,
                displayName: `Участник ${participantNumber}`,
            });
            expect(acknowledgement.ok).toBe(true);
        }

        const fifthSocket = await connectClient();
        const rejectedJoin = await joinClient({
            socket: fifthSocket,
            displayName: 'Участник 5',
        });

        expect(rejectedJoin).toEqual({
            ok: false,
            error: {
                code: SocketErrorCodes.ROOM_FULL,
                message: 'Комната заполнена',
            },
        });
    });

    it('admits exactly one parallel contender for the final room slot', async () => {
        const initiallyOccupiedSlots = ROOM_CAPACITY - 1;

        for (
            let participantNumber = 1;
            participantNumber <= initiallyOccupiedSlots;
            participantNumber += 1
        ) {
            const socket = await connectClient();
            await joinClient({
                socket,
                displayName: `Участник ${participantNumber}`,
            });
        }

        const firstContender = await connectClient();
        const secondContender = await connectClient();
        const acknowledgements = await Promise.all([
            joinClient({ socket: firstContender, displayName: 'Претендент 1' }),
            joinClient({ socket: secondContender, displayName: 'Претендент 2' }),
        ]);
        const successfulJoins = acknowledgements.filter(({ ok }) => ok);
        const fullRoomRejections = acknowledgements.filter(
            ({ error }) => error?.code === SocketErrorCodes.ROOM_FULL,
        );

        expect(successfulJoins).toHaveLength(1);
        expect(fullRoomRejections).toHaveLength(1);
        expect(server.roomService.getRoomSnapshot('room-1').participants).toHaveLength(
            ROOM_CAPACITY,
        );
    });

    it('delivers server-authored chat to every room member', async () => {
        const firstSocket = await connectClient();
        const secondSocket = await connectClient();
        await joinClient({ socket: firstSocket, displayName: 'Алекс' });
        await joinClient({ socket: secondSocket, displayName: 'Мария' });
        const firstDelivery = waitForEvent({
            socket: firstSocket,
            eventName: SocketEvents.CHAT_MESSAGE,
        });
        const secondDelivery = waitForEvent({
            socket: secondSocket,
            eventName: SocketEvents.CHAT_MESSAGE,
        });
        const acknowledgementPromise = emitWithAcknowledgement({
            socket: firstSocket,
            eventName: SocketEvents.CHAT_SEND,
            payload: {
                text: '  Привет!  ',
                senderName: 'Подделка',
                createdAt: 1,
            },
        });
        const [acknowledgement, firstEvent, secondEvent] = await Promise.all([
            acknowledgementPromise,
            firstDelivery,
            secondDelivery,
        ]);

        expect(acknowledgement.ok).toBe(true);
        expect(firstEvent.message.senderName).toBe('Алекс');
        expect(firstEvent.message.text).toBe('Привет!');
        expect(firstEvent.message.createdAt).toEqual(expect.any(Number));
        expect(secondEvent).toEqual(firstEvent);
    });

    it('disconnect frees a slot and creates exactly one leave event', async () => {
        const sockets = [];

        for (
            let participantNumber = 1;
            participantNumber <= ROOM_CAPACITY;
            participantNumber += 1
        ) {
            const socket = await connectClient();
            sockets.push(socket);
            await joinClient({
                socket,
                displayName: `Участник ${participantNumber}`,
            });
        }

        const leaveEvents = [];
        sockets[0].on(SocketEvents.ROOM_PARTICIPANT_LEFT, (payload) => {
            leaveEvents.push(payload);
        });
        const leaveEventPromise = waitForEvent({
            socket: sockets[0],
            eventName: SocketEvents.ROOM_PARTICIPANT_LEFT,
        });
        sockets[ROOM_CAPACITY - 1].disconnect();
        await leaveEventPromise;

        const replacementSocket = await connectClient();
        const replacementJoin = await joinClient({
            socket: replacementSocket,
            displayName: 'Новый участник',
        });

        expect(replacementJoin.ok).toBe(true);
        expect(leaveEvents).toHaveLength(1);
    });

    it('does not duplicate leave events after explicit leave and disconnect', async () => {
        const observerSocket = await connectClient();
        const leavingSocket = await connectClient();
        await joinClient({ socket: observerSocket, displayName: 'Наблюдатель' });
        await joinClient({ socket: leavingSocket, displayName: 'Выходящий' });
        const leaveEvents = [];
        observerSocket.on(SocketEvents.ROOM_PARTICIPANT_LEFT, (payload) => {
            leaveEvents.push(payload);
        });

        const leaveAcknowledgement = await emitWithAcknowledgement({
            socket: leavingSocket,
            eventName: SocketEvents.ROOM_LEAVE,
            payload: {},
        });
        leavingSocket.disconnect();
        await settleEvents();

        expect(leaveAcknowledgement).toEqual({ ok: true });
        expect(leaveEvents).toHaveLength(1);
        expect(leaveEvents[0].systemMessage.text).toBe('Выходящий вышел из комнаты');
    });

    it('frees a slot on explicit leave and lets the same socket join again', async () => {
        const sockets = [];

        for (
            let participantNumber = 1;
            participantNumber <= ROOM_CAPACITY;
            participantNumber += 1
        ) {
            const socket = await connectClient();
            sockets.push(socket);
            await joinClient({
                socket,
                displayName: `Участник ${participantNumber}`,
            });
        }

        const returningSocket = sockets[ROOM_CAPACITY - 1];
        const leaveEventPromise = waitForEvent({
            socket: sockets[0],
            eventName: SocketEvents.ROOM_PARTICIPANT_LEFT,
        });
        const leaveAcknowledgementPromise = emitWithAcknowledgement({
            socket: returningSocket,
            eventName: SocketEvents.ROOM_LEAVE,
            payload: {},
        });
        const [leaveAcknowledgement] = await Promise.all([
            leaveAcknowledgementPromise,
            leaveEventPromise,
        ]);

        expect(leaveAcknowledgement).toEqual({ ok: true });
        expect(server.roomService.getRoomSnapshot('room-1').participants).toHaveLength(
            ROOM_CAPACITY - 1,
        );

        const rejoinAcknowledgement = await joinClient({
            socket: returningSocket,
            displayName: 'Вернувшийся',
        });

        expect(rejoinAcknowledgement.ok).toBe(true);
        expect(server.roomService.getRoomSnapshot('room-1').participants).toHaveLength(
            ROOM_CAPACITY,
        );
    });

    it('does not duplicate leave events when leave and disconnect happen together', async () => {
        const observerSocket = await connectClient();
        const leavingSocket = await connectClient();
        await joinClient({ socket: observerSocket, displayName: 'Наблюдатель' });
        await joinClient({ socket: leavingSocket, displayName: 'Выходящий' });
        const leaveEvents = [];
        observerSocket.on(SocketEvents.ROOM_PARTICIPANT_LEFT, (payload) => {
            leaveEvents.push(payload);
        });

        leavingSocket.emit(SocketEvents.ROOM_LEAVE, {}, () => {});
        leavingSocket.disconnect();
        await settleEvents();

        expect(leaveEvents).toHaveLength(1);
        expect(leaveEvents[0].systemMessage.text).toBe('Выходящий вышел из комнаты');
    });

    it('deletes the room after the final participant disconnects', async () => {
        const socket = await connectClient();
        await joinClient({
            socket,
            roomId: 'temporary-room',
            displayName: 'Последний',
        });

        socket.disconnect();
        await settleEvents();

        expect(server.roomService.getRoomSnapshot('temporary-room')).toBeNull();
        expect(server.roomService.getRoomCount()).toBe(0);
    });

    it('rejects cross-room signaling without relaying the offer', async () => {
        const sourceSocket = await connectClient();
        const targetSocket = await connectClient();
        await joinClient({
            socket: sourceSocket,
            roomId: 'first-room',
            displayName: 'Источник',
        });
        await joinClient({
            socket: targetSocket,
            roomId: 'second-room',
            displayName: 'Цель',
        });
        const offerListener = vi.fn();
        targetSocket.on(SocketEvents.WEBRTC_OFFER, offerListener);

        const acknowledgement = await emitWithAcknowledgement({
            socket: sourceSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
            payload: {
                targetParticipantId: targetSocket.id,
                description: { type: 'offer', sdp: 'valid-sdp' },
            },
        });
        await settleEvents();

        expect(acknowledgement.error.code).toBe(SocketErrorCodes.CROSS_ROOM_SIGNALING);
        expect(offerListener).not.toHaveBeenCalled();
    });

    it('uses the real source identity when relaying signaling', async () => {
        const sourceSocket = await connectClient();
        const targetSocket = await connectClient();
        await joinClient({ socket: sourceSocket, displayName: 'Источник' });
        await joinClient({ socket: targetSocket, displayName: 'Цель' });
        const offerEventPromise = waitForEvent({
            socket: targetSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
        });
        const acknowledgementPromise = emitWithAcknowledgement({
            socket: sourceSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
            payload: {
                targetParticipantId: targetSocket.id,
                sourceParticipantId: 'forged-source',
                description: { type: 'offer', sdp: 'valid-sdp', extra: 'ignored' },
            },
        });
        const [acknowledgement, offerEvent] = await Promise.all([
            acknowledgementPromise,
            offerEventPromise,
        ]);

        expect(acknowledgement).toEqual({ ok: true });
        expect(offerEvent).toEqual({
            sourceParticipantId: sourceSocket.id,
            description: { type: 'offer', sdp: 'valid-sdp' },
        });
    });

    it('accepts a maximum valid SDP below the Socket.io transport limit', async () => {
        const sourceSocket = await connectClient();
        const targetSocket = await connectClient();
        await joinClient({ socket: sourceSocket, displayName: 'Источник' });
        await joinClient({ socket: targetSocket, displayName: 'Цель' });
        const maximumValidSdp = 's'.repeat(SESSION_DESCRIPTION_MAX_LENGTH);
        const offerEventPromise = waitForEvent({
            socket: targetSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
        });
        const acknowledgementPromise = emitWithAcknowledgement({
            socket: sourceSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
            payload: {
                targetParticipantId: targetSocket.id,
                description: { type: 'offer', sdp: maximumValidSdp },
            },
        });
        const [acknowledgement, offerEvent] = await Promise.all([
            acknowledgementPromise,
            offerEventPromise,
        ]);

        expect(acknowledgement).toEqual({ ok: true });
        expect(offerEvent.description.sdp).toHaveLength(SESSION_DESCRIPTION_MAX_LENGTH);
    });

    it('disconnects an oversized transport packet before handling it and keeps serving', async () => {
        const observerSocket = await connectClient();
        const oversizedSocket = await connectClient();
        await joinClient({ socket: observerSocket, displayName: 'Наблюдатель' });
        await joinClient({ socket: oversizedSocket, displayName: 'Отправитель' });
        const disconnectPromise = waitForEvent({
            socket: oversizedSocket,
            eventName: SocketEvents.DISCONNECT,
        });
        const leaveEventPromise = waitForEvent({
            socket: observerSocket,
            eventName: SocketEvents.ROOM_PARTICIPANT_LEFT,
        });

        oversizedSocket.emit(SocketEvents.CHAT_SEND, {
            text: 'Не должно сохраниться',
            ignoredPadding: 'x'.repeat(SOCKET_MAX_HTTP_BUFFER_SIZE_BYTES),
        });
        await Promise.all([disconnectPromise, leaveEventPromise]);

        const roomSnapshot = server.roomService.getRoomSnapshot('room-1');
        expect(roomSnapshot.userMessages).toEqual([]);

        const chatEventPromise = waitForEvent({
            socket: observerSocket,
            eventName: SocketEvents.CHAT_MESSAGE,
        });
        const acknowledgementPromise = emitWithAcknowledgement({
            socket: observerSocket,
            eventName: SocketEvents.CHAT_SEND,
            payload: { text: 'Сервер продолжает работать' },
        });
        const [acknowledgement, chatEvent] = await Promise.all([
            acknowledgementPromise,
            chatEventPromise,
        ]);

        expect(acknowledgement.ok).toBe(true);
        expect(chatEvent.message.text).toBe('Сервер продолжает работать');
    });

    it.each([
        {
            eventName: SocketEvents.WEBRTC_ANSWER,
            payloadValue: { description: { type: 'answer', sdp: 'valid-answer' } },
            expectedValue: { description: { type: 'answer', sdp: 'valid-answer' } },
        },
        {
            eventName: SocketEvents.WEBRTC_ICE_CANDIDATE,
            payloadValue: {
                candidate: {
                    candidate: 'candidate:1 1 UDP 1 127.0.0.1 9000 typ host',
                    sdpMid: '0',
                    sdpMLineIndex: 0,
                    usernameFragment: 'fragment',
                },
            },
            expectedValue: {
                candidate: {
                    candidate: 'candidate:1 1 UDP 1 127.0.0.1 9000 typ host',
                    sdpMid: '0',
                    sdpMLineIndex: 0,
                    usernameFragment: 'fragment',
                },
            },
        },
    ])(
        'relays $eventName only to a same-room target',
        async ({ eventName, payloadValue, expectedValue }) => {
            const sourceSocket = await connectClient();
            const targetSocket = await connectClient();
            await joinClient({ socket: sourceSocket, displayName: 'Источник' });
            await joinClient({ socket: targetSocket, displayName: 'Цель' });
            const relayedEventPromise = waitForEvent({
                socket: targetSocket,
                eventName,
            });
            const acknowledgementPromise = emitWithAcknowledgement({
                socket: sourceSocket,
                eventName,
                payload: {
                    targetParticipantId: targetSocket.id,
                    ...payloadValue,
                },
            });
            const [acknowledgement, relayedEvent] = await Promise.all([
                acknowledgementPromise,
                relayedEventPromise,
            ]);

            expect(acknowledgement).toEqual({ ok: true });
            expect(relayedEvent).toEqual({
                sourceParticipantId: sourceSocket.id,
                ...expectedValue,
            });
        },
    );

    it('rejects signaling to a participant that has already left', async () => {
        const sourceSocket = await connectClient();
        const targetSocket = await connectClient();
        await joinClient({ socket: sourceSocket, displayName: 'Источник' });
        await joinClient({ socket: targetSocket, displayName: 'Цель' });
        const targetParticipantId = targetSocket.id;
        targetSocket.disconnect();
        await settleEvents();

        const acknowledgement = await emitWithAcknowledgement({
            socket: sourceSocket,
            eventName: SocketEvents.WEBRTC_OFFER,
            payload: {
                targetParticipantId,
                description: { type: 'offer', sdp: 'valid-sdp' },
            },
        });

        expect(acknowledgement.error.code).toBe(SocketErrorCodes.TARGET_NOT_FOUND);
    });

    it('rejects a malformed chat payload at the transport boundary', async () => {
        const socket = await connectClient();
        await joinClient({ socket, displayName: 'Алекс' });

        const acknowledgement = await emitWithAcknowledgement({
            socket,
            eventName: SocketEvents.CHAT_SEND,
            payload: { text: '   ' },
        });

        expect(acknowledgement.error.code).toBe(SocketErrorCodes.VALIDATION_ERROR);
    });

    it('broadcasts canonical media state only to the other participants', async () => {
        const sourceSocket = await connectClient();
        const targetSocket = await connectClient();
        await joinClient({ socket: sourceSocket, displayName: 'Источник' });
        await joinClient({ socket: targetSocket, displayName: 'Цель' });
        const updateEventPromise = waitForEvent({
            socket: targetSocket,
            eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATED,
        });
        const acknowledgementPromise = emitWithAcknowledgement({
            socket: sourceSocket,
            eventName: SocketEvents.PARTICIPANT_MEDIA_UPDATE,
            payload: {
                audioEnabled: false,
                videoEnabled: false,
                participantId: 'forged-source',
            },
        });
        const [acknowledgement, updateEvent] = await Promise.all([
            acknowledgementPromise,
            updateEventPromise,
        ]);

        expect(acknowledgement).toEqual({ ok: true });
        expect(updateEvent).toEqual({
            participantId: sourceSocket.id,
            audioEnabled: false,
            videoEnabled: false,
        });
    });
});
