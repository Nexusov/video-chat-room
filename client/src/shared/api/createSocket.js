import { io } from 'socket.io-client';

import { SOCKET_CONNECTION_TIMEOUT_MILLISECONDS } from '../config/constants';

/** Creates a Socket.io client whose reconnection is always controlled by the user */
export const createSocket = ({ socketFactory = io } = {}) => {
  const socketOptions = {
    autoConnect: false,
    reconnection: false,
    timeout: SOCKET_CONNECTION_TIMEOUT_MILLISECONDS,
  };
  const socketServerUrl = import.meta.env.VITE_SOCKET_SERVER_URL?.trim();

  if (socketServerUrl) {
    return socketFactory(socketServerUrl, socketOptions);
  }

  return socketFactory(socketOptions);
};
