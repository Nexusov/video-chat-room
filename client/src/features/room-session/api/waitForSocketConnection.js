import { CLIENT_ERROR_CODE, SOCKET_CONNECTION_TIMEOUT_MILLISECONDS } from '../../../shared/config';
import { ROOM_SESSION_TEXT } from '../constants';
import { createFailure, createSuccess } from '../utils/createActionResult';

/** Waits for a manually started Socket.io connection without reconnecting */
export const waitForSocketConnection = ({ socket }) =>
    new Promise((resolve) => {
        let completed = false;
        let timeoutId = null;

        /** Removes temporary listeners and resolves the connection attempt once */
        const complete = (result) => {
            if (completed) {
                return;
            }

            completed = true;
            globalThis.clearTimeout(timeoutId);
            socket.off('connect', handleConnect);
            socket.off('connect_error', handleConnectError);
            resolve(result);
        };

        /** Resolves a successful manual connection */
        const handleConnect = () => {
            complete(createSuccess());
        };

        /** Resolves an initial connection failure with a safe error */
        const handleConnectError = () => {
            complete(
                createFailure({
                    code: CLIENT_ERROR_CODE.SERVER_UNAVAILABLE,
                    message: ROOM_SESSION_TEXT.SERVER_UNAVAILABLE,
                }),
            );
        };

        timeoutId = globalThis.setTimeout(
            handleConnectError,
            SOCKET_CONNECTION_TIMEOUT_MILLISECONDS,
        );

        socket.on('connect', handleConnect);
        socket.on('connect_error', handleConnectError);
        socket.connect();
    });

