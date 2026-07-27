import { CLIENT_ERROR_CODE } from '../../../shared/config';
import { ROOM_SESSION_TEXT } from '../constants';

/** Creates a normalized action failure for UI consumers */
export const createFailure = ({ code, message }) => ({
    ok: false,
    error: { code, message },
});

/** Creates a normalized successful action result */
export const createSuccess = (data = {}) => ({
    ok: true,
    data,
});

/** Converts a Socket.io acknowledgement into the public action contract */
export const normalizeAcknowledgement = (response) => {
    if (response?.ok) {
        return createSuccess(response.data ?? {});
    }

    return createFailure({
        code: response?.error?.code ?? CLIENT_ERROR_CODE.INTERNAL_ERROR,
        message: response?.error?.message ?? ROOM_SESSION_TEXT.REQUEST_FAILED,
    });
};

