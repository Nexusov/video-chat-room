import { vi } from 'vitest';
import { SOCKET_EVENTS } from '../../../shared/api';

/** Creates a Socket.io test double with configurable join acknowledgement */
export const createFakeSocket = ({ joinResponse, deferJoinAcknowledgement = false }) => {
    const listeners = new Map();
    const outgoingEvents = [];
    let pendingJoinAcknowledgement = null;

    /** Dispatches one server event to registered client listeners */
    const dispatch = ({ event, payload }) => {
        [...(listeners.get(event) ?? [])].forEach((listener) => listener(payload));
    };

    const socket = {
        connected: false,
        outgoingEvents,
        on: vi.fn((event, listener) => {
            const eventListeners = listeners.get(event) ?? new Set();
            eventListeners.add(listener);
            listeners.set(event, eventListeners);
        }),
        off: vi.fn((event, listener) => {
            listeners.get(event)?.delete(listener);
        }),
        connect: vi.fn(() => {
            socket.connected = true;
            queueMicrotask(() => dispatch({ event: 'connect' }));
        }),
        disconnect: vi.fn(() => {
            const wasConnected = socket.connected;
            socket.connected = false;

            if (wasConnected) {
                dispatch({ event: 'disconnect' });
            }
        }),
        emit: vi.fn((event, payload, acknowledgement) => {
            outgoingEvents.push({ event, payload });

            if (event === SOCKET_EVENTS.ROOM_JOIN) {
                if (deferJoinAcknowledgement) {
                    pendingJoinAcknowledgement = acknowledgement;

                    return;
                }

                acknowledgement(joinResponse);

                return;
            }

            acknowledgement?.({ ok: true, data: {} });
        }),
        serverDisconnect: () => {
            socket.connected = false;
            dispatch({ event: 'disconnect' });
        },
        respondToJoin: () => {
            pendingJoinAcknowledgement?.(joinResponse);
            pendingJoinAcknowledgement = null;
        },
    };

    return socket;
};

