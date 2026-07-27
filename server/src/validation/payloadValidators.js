import {
    CHAT_MESSAGE_MAX_LENGTH,
    DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_MIN_LENGTH,
    ICE_CANDIDATE_MAX_LENGTH,
    ICE_FIELD_MAX_LENGTH,
    PARTICIPANT_ID_MAX_LENGTH,
    ROOM_ID_MAX_LENGTH,
    SESSION_DESCRIPTION_MAX_LENGTH,
} from '../constants/appLimits.js';
import { SocketErrorCodes } from '../constants/socketEvents.js';

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const DISPLAY_NAME_PATTERN = /^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u;
const OFFER_DESCRIPTION_TYPE = 'offer';
const ANSWER_DESCRIPTION_TYPE = 'answer';

/** Checks whether a value is a non-array object */
const isObjectPayload = (value) => {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/** Counts user-visible Unicode code points in a string */
const getCharacterCount = (value) => {
    return Array.from(value).length;
};

/** Creates a successful validation result */
const createSuccessResult = (value) => {
    return { ok: true, value };
};

/** Creates a failed validation result with a safe client-facing message */
const createFailureResult = ({ message, errorCode = SocketErrorCodes.VALIDATION_ERROR }) => {
    return { ok: false, errorCode, message };
};

/** Validates and normalizes a room identifier */
export const validateRoomId = (roomId) => {
    if (typeof roomId !== 'string') {
        return createFailureResult({
            message: 'Некорректный идентификатор комнаты',
        });
    }

    const normalizedRoomId = roomId.trim();
    const roomIdLength = getCharacterCount(normalizedRoomId);
    const isValidLength = roomIdLength >= 1 && roomIdLength <= ROOM_ID_MAX_LENGTH;

    if (!isValidLength || !ROOM_ID_PATTERN.test(normalizedRoomId)) {
        return createFailureResult({
            message: 'Некорректный идентификатор комнаты',
        });
    }

    return createSuccessResult(normalizedRoomId);
};

/** Validates and normalizes a participant display name */
export const validateDisplayName = (displayName) => {
    if (typeof displayName !== 'string') {
        return createFailureResult({ message: 'Введите корректное имя' });
    }

    const normalizedDisplayName = displayName.trim();
    const displayNameLength = getCharacterCount(normalizedDisplayName);
    const isValidLength =
        displayNameLength >= DISPLAY_NAME_MIN_LENGTH &&
        displayNameLength <= DISPLAY_NAME_MAX_LENGTH;

    if (!isValidLength) {
        return createFailureResult({
            message: `Имя должно содержать от ${DISPLAY_NAME_MIN_LENGTH} до ${DISPLAY_NAME_MAX_LENGTH} символов`,
        });
    }

    if (!DISPLAY_NAME_PATTERN.test(normalizedDisplayName)) {
        return createFailureResult({
            message: 'Имя может содержать только буквы, цифры, одиночные пробелы и дефисы',
        });
    }

    return createSuccessResult(normalizedDisplayName);
};

/** Validates and normalizes a plain-text chat message */
export const validateChatMessage = (text) => {
    if (typeof text !== 'string') {
        return createFailureResult({ message: 'Введите сообщение' });
    }

    const normalizedText = text.trim();
    const messageLength = getCharacterCount(normalizedText);
    const isValidLength = messageLength >= 1 && messageLength <= CHAT_MESSAGE_MAX_LENGTH;

    if (!isValidLength) {
        return createFailureResult({
            message: 'Сообщение должно содержать от 1 до 1000 символов',
        });
    }

    return createSuccessResult(normalizedText);
};

/** Validates the complete room join payload */
export const validateJoinPayload = (payload) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({ message: 'Некорректные данные входа' });
    }

    const roomIdResult = validateRoomId(payload.roomId);

    if (!roomIdResult.ok) {
        return roomIdResult;
    }

    const displayNameResult = validateDisplayName(payload.displayName);

    if (!displayNameResult.ok) {
        return displayNameResult;
    }

    const hasValidMediaState =
        typeof payload.audioEnabled === 'boolean' && typeof payload.videoEnabled === 'boolean';

    if (!hasValidMediaState) {
        return createFailureResult({
            message: 'Некорректное состояние камеры или микрофона',
        });
    }

    return createSuccessResult({
        roomId: roomIdResult.value,
        displayName: displayNameResult.value,
        audioEnabled: payload.audioEnabled,
        videoEnabled: payload.videoEnabled,
    });
};

/** Validates the explicit leave payload */
export const validateLeavePayload = (payload) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({ message: 'Некорректные данные выхода' });
    }

    return createSuccessResult({});
};

/** Validates a complete participant media-state update */
export const validateMediaUpdatePayload = (payload) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({
            message: 'Некорректное состояние камеры или микрофона',
        });
    }

    const hasValidMediaState =
        typeof payload.audioEnabled === 'boolean' && typeof payload.videoEnabled === 'boolean';

    if (!hasValidMediaState) {
        return createFailureResult({
            message: 'Некорректное состояние камеры или микрофона',
        });
    }

    return createSuccessResult({
        audioEnabled: payload.audioEnabled,
        videoEnabled: payload.videoEnabled,
    });
};

/** Validates a chat send payload and returns canonical plain text */
export const validateChatPayload = (payload) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({ message: 'Некорректное сообщение' });
    }

    const messageResult = validateChatMessage(payload.text);

    if (!messageResult.ok) {
        return messageResult;
    }

    return createSuccessResult({ text: messageResult.value });
};

/** Validates an internal Socket.io participant identifier */
const validateParticipantId = (participantId) => {
    if (typeof participantId !== 'string') {
        return createFailureResult({
            message: 'Некорректный получатель WebRTC-сигнала',
        });
    }

    const normalizedParticipantId = participantId.trim();
    const participantIdLength = normalizedParticipantId.length;
    const isValidLength =
        participantIdLength >= 1 && participantIdLength <= PARTICIPANT_ID_MAX_LENGTH;

    if (!isValidLength) {
        return createFailureResult({
            message: 'Некорректный получатель WebRTC-сигнала',
        });
    }

    return createSuccessResult(normalizedParticipantId);
};

/** Validates an offer or answer session description */
const validateSessionDescription = ({ description, expectedType }) => {
    if (!isObjectPayload(description)) {
        return createFailureResult({
            message: 'Некорректное описание WebRTC-сессии',
        });
    }

    if (description.type !== expectedType) {
        return createFailureResult({
            errorCode: SocketErrorCodes.UNSUPPORTED_SIGNAL,
            message: 'Неподдерживаемый тип WebRTC-сигнала',
        });
    }

    const hasValidDescription =
        typeof description.sdp === 'string' &&
        description.sdp.length >= 1 &&
        description.sdp.length <= SESSION_DESCRIPTION_MAX_LENGTH;

    if (!hasValidDescription) {
        return createFailureResult({
            message: 'Некорректное описание WebRTC-сессии',
        });
    }

    return createSuccessResult({ type: expectedType, sdp: description.sdp });
};

/** Validates a complete offer or answer relay payload */
export const validateSessionDescriptionPayload = ({ payload, expectedType }) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({ message: 'Некорректный WebRTC-сигнал' });
    }

    const participantIdResult = validateParticipantId(payload.targetParticipantId);

    if (!participantIdResult.ok) {
        return participantIdResult;
    }

    const descriptionResult = validateSessionDescription({
        description: payload.description,
        expectedType,
    });

    if (!descriptionResult.ok) {
        return descriptionResult;
    }

    return createSuccessResult({
        targetParticipantId: participantIdResult.value,
        description: descriptionResult.value,
    });
};

/** Validates optional ICE string fields while preserving null values */
const validateOptionalIceString = (value) => {
    const isMissingOrNull = value === null || value === undefined;

    if (isMissingOrNull) {
        return true;
    }

    return typeof value === 'string' && value.length <= ICE_FIELD_MAX_LENGTH;
};

/** Validates and canonicalizes an ICE candidate object */
const validateIceCandidate = (candidate) => {
    if (!isObjectPayload(candidate)) {
        return createFailureResult({ message: 'Некорректный ICE-кандидат' });
    }

    const hasValidCandidate =
        typeof candidate.candidate === 'string' &&
        candidate.candidate.length <= ICE_CANDIDATE_MAX_LENGTH;
    const hasValidSdpMid = validateOptionalIceString(candidate.sdpMid);
    const isNullableLineIndex =
        candidate.sdpMLineIndex === null || candidate.sdpMLineIndex === undefined;
    const hasIntegerLineIndex =
        Number.isInteger(candidate.sdpMLineIndex) && candidate.sdpMLineIndex >= 0;
    const hasValidLineIndex = isNullableLineIndex || hasIntegerLineIndex;
    const hasValidUsernameFragment = validateOptionalIceString(candidate.usernameFragment);
    const hasValidIceFields =
        hasValidCandidate && hasValidSdpMid && hasValidLineIndex && hasValidUsernameFragment;

    if (!hasValidIceFields) {
        return createFailureResult({ message: 'Некорректный ICE-кандидат' });
    }

    return createSuccessResult({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex: candidate.sdpMLineIndex ?? null,
        usernameFragment: candidate.usernameFragment ?? null,
    });
};

/** Validates a complete ICE candidate relay payload */
export const validateIceCandidatePayload = (payload) => {
    if (!isObjectPayload(payload)) {
        return createFailureResult({ message: 'Некорректный WebRTC-сигнал' });
    }

    const participantIdResult = validateParticipantId(payload.targetParticipantId);

    if (!participantIdResult.ok) {
        return participantIdResult;
    }

    const candidateResult = validateIceCandidate(payload.candidate);

    if (!candidateResult.ok) {
        return candidateResult;
    }

    return createSuccessResult({
        targetParticipantId: participantIdResult.value,
        candidate: candidateResult.value,
    });
};

export const SessionDescriptionTypes = Object.freeze({
    OFFER: OFFER_DESCRIPTION_TYPE,
    ANSWER: ANSWER_DESCRIPTION_TYPE,
});

