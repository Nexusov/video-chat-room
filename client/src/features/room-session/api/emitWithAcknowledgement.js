import { CLIENT_ERROR_CODE, SOCKET_ACK_TIMEOUT_MILLISECONDS } from '../../../shared/config';
import { ROOM_SESSION_TEXT } from '../constants';
import { createFailure, normalizeAcknowledgement } from '../utils/createActionResult';

/** Emits one acknowledged event with a finite client-side timeout */
export const emitWithAcknowledgement = ({ socket, event, payload }) =>
    new Promise((resolve) => {
        let completed = false;
        let timeoutId = null;

        /** Resolves once and releases the acknowledgement timeout */
        const complete = (result) => {
            if (completed) {
                return;
            }

            completed = true;
            globalThis.clearTimeout(timeoutId);
            resolve(result);
        };

        timeoutId = globalThis.setTimeout(() => {
            complete(
                createFailure({
                    code: CLIENT_ERROR_CODE.REQUEST_TIMEOUT,
                    message: ROOM_SESSION_TEXT.REQUEST_TIMEOUT,
                }),
            );
        }, SOCKET_ACK_TIMEOUT_MILLISECONDS);

        socket.emit(event, payload, (response) => {
            complete(normalizeAcknowledgement(response));
        });
    });

