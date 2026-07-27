import {
    CHAT_MESSAGE_MAX_LENGTH,
    DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_MIN_LENGTH,
    ROOM_ID_MAX_LENGTH,
} from '../config/constants';

const DISPLAY_NAME_PATTERN = /^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u;
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Counts Unicode code points consistently with the server validators */
const getCharacterCount = (value) => Array.from(value).length;

/** Builds a successful validation result with a normalized value */
const createValidResult = (value) => ({
    isValid: true,
    value,
    error: null,
});

/** Builds a failed validation result without hiding the normalized value */
const createInvalidResult = ({ value, error }) => ({
    isValid: false,
    value,
    error,
});

/** Normalizes a form value without coercing objects into trusted text */
const normalizeText = (value) => (typeof value === 'string' ? value.trim() : '');

/** Validates a display name against the shared product limits */
export const validateDisplayName = (value) => {
    const normalizedValue = normalizeText(value);

    if (!normalizedValue) {
        return createInvalidResult({
            value: normalizedValue,
            error: 'Введите имя.',
        });
    }

    const displayNameLength = getCharacterCount(normalizedValue);
    const hasValidLength =
        displayNameLength >= DISPLAY_NAME_MIN_LENGTH &&
        displayNameLength <= DISPLAY_NAME_MAX_LENGTH;

    if (!hasValidLength) {
        return createInvalidResult({
            value: normalizedValue,
            error: `Имя должно содержать от ${DISPLAY_NAME_MIN_LENGTH} до ${DISPLAY_NAME_MAX_LENGTH} символов.`,
        });
    }

    if (!DISPLAY_NAME_PATTERN.test(normalizedValue)) {
        return createInvalidResult({
            value: normalizedValue,
            error: 'Используйте только буквы, цифры, одиночные пробелы и дефисы.',
        });
    }

    return createValidResult(normalizedValue);
};

/** Validates a room identifier accepted by both application layers */
export const validateRoomId = (value) => {
    const normalizedValue = normalizeText(value);
    const normalizedLength = getCharacterCount(normalizedValue);
    const hasValidLength = normalizedLength && normalizedLength <= ROOM_ID_MAX_LENGTH;

    if (!hasValidLength || !ROOM_ID_PATTERN.test(normalizedValue)) {
        return createInvalidResult({
            value: normalizedValue,
            error: 'Некорректный идентификатор комнаты.',
        });
    }

    return createValidResult(normalizedValue);
};

/** Validates and trims a chat message before it reaches Socket.io */
export const validateChatMessage = (value) => {
    const normalizedValue = normalizeText(value);

    if (!normalizedValue) {
        return createInvalidResult({
            value: normalizedValue,
            error: 'Введите сообщение.',
        });
    }

    if (getCharacterCount(normalizedValue) > CHAT_MESSAGE_MAX_LENGTH) {
        return createInvalidResult({
            value: normalizedValue,
            error: `Сообщение должно содержать не более ${CHAT_MESSAGE_MAX_LENGTH} символов.`,
        });
    }

    return createValidResult(normalizedValue);
};

