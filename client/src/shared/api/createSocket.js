import { io } from 'socket.io-client';

import { SOCKET_CONNECTION_TIMEOUT_MILLISECONDS } from '../config/constants';

/** Creates a Socket.io client whose reconnection is always controlled by the user */
export const createSocket = ({ socketFactory = io } = {}) =>
    socketFactory({
        autoConnect: false,
        reconnection: false,
        timeout: SOCKET_CONNECTION_TIMEOUT_MILLISECONDS,
    });

