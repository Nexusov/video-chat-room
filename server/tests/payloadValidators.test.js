import { describe, expect, it } from 'vitest';
import { DISPLAY_NAME_MAX_LENGTH, DISPLAY_NAME_MIN_LENGTH } from '../src/constants/appLimits.js';
import { SocketErrorCodes } from '../src/constants/socketEvents.js';
import {
    SessionDescriptionTypes,
    validateChatMessage,
    validateChatPayload,
    validateDisplayName,
    validateIceCandidatePayload,
    validateJoinPayload,
    validateLeavePayload,
    validateMediaUpdatePayload,
    validateRoomId,
    validateSessionDescriptionPayload,
} from '../src/validation/payloadValidators.js';

const MINIMUM_DISPLAY_NAME = 'А'.repeat(DISPLAY_NAME_MIN_LENGTH);
const TOO_SHORT_DISPLAY_NAME = 'А'.repeat(DISPLAY_NAME_MIN_LENGTH - 1);
const MAXIMUM_DISPLAY_NAME = 'А'.repeat(DISPLAY_NAME_MAX_LENGTH);
const TOO_LONG_DISPLAY_NAME = 'А'.repeat(DISPLAY_NAME_MAX_LENGTH + 1);
const MAXIMUM_CHAT_MESSAGE = 'а'.repeat(1_000);
const TOO_LONG_CHAT_MESSAGE = 'а'.repeat(1_001);
const MAXIMUM_SESSION_DESCRIPTION = 's'.repeat(100_000);
const TOO_LONG_SESSION_DESCRIPTION = 's'.repeat(100_001);
const MAXIMUM_ICE_CANDIDATE = 'c'.repeat(4_096);
const TOO_LONG_ICE_CANDIDATE = 'c'.repeat(4_097);

describe('payload validators', () => {
    it('normalizes valid room identifiers, names and messages', () => {
        expect(validateRoomId(' room_1-test ')).toEqual({
            ok: true,
            value: 'room_1-test',
        });
        expect(validateDisplayName(' Алекс 42 ')).toEqual({
            ok: true,
            value: 'Алекс 42',
        });
        expect(validateChatMessage(' Привет! <b>plain text</b> ')).toEqual({
            ok: true,
            value: 'Привет! <b>plain text</b>',
        });
    });

    it('accepts Unicode names and exact length boundaries', () => {
        expect(validateDisplayName('Мария-Ли 7').ok).toBe(true);
        expect(validateDisplayName('张伟').ok).toBe(true);
        expect(validateDisplayName(MINIMUM_DISPLAY_NAME).ok).toBe(true);
        expect(validateDisplayName(MAXIMUM_DISPLAY_NAME).ok).toBe(true);
        expect(validateChatMessage(MAXIMUM_CHAT_MESSAGE).ok).toBe(true);
    });

    it('rejects empty, oversized and special-character names', () => {
        expect(validateDisplayName('   ').ok).toBe(false);
        expect(validateDisplayName(TOO_SHORT_DISPLAY_NAME)).toEqual({
            ok: false,
            errorCode: SocketErrorCodes.VALIDATION_ERROR,
            message: `Имя должно содержать от ${DISPLAY_NAME_MIN_LENGTH} до ${DISPLAY_NAME_MAX_LENGTH} символов`,
        });
        expect(validateDisplayName(TOO_LONG_DISPLAY_NAME).ok).toBe(false);
        expect(validateDisplayName('Алекс<script>').ok).toBe(false);
        expect(validateDisplayName('Алекс  Иван').ok).toBe(false);
        expect(validateDisplayName('Алекс_Иван').ok).toBe(false);
    });

    it('rejects invalid room identifiers and empty or oversized messages', () => {
        expect(validateRoomId('../room').ok).toBe(false);
        expect(validateRoomId('').ok).toBe(false);
        expect(validateChatMessage('   ').ok).toBe(false);
        expect(validateChatMessage(TOO_LONG_CHAT_MESSAGE).ok).toBe(false);
    });

    it('canonicalizes a valid join and ignores forged extra fields', () => {
        const result = validateJoinPayload({
            roomId: ' room-1 ',
            displayName: ' Алекс ',
            audioEnabled: true,
            videoEnabled: false,
            participantId: 'forged-id',
        });

        expect(result).toEqual({
            ok: true,
            value: {
                roomId: 'room-1',
                displayName: 'Алекс',
                audioEnabled: true,
                videoEnabled: false,
            },
        });
    });

    it('rejects malformed join, leave, chat and media payloads', () => {
        expect(validateJoinPayload(null).ok).toBe(false);
        expect(
            validateJoinPayload({
                roomId: 'room',
                displayName: 'Алекс',
                audioEnabled: 'yes',
                videoEnabled: true,
            }).ok,
        ).toBe(false);
        expect(validateLeavePayload(null).ok).toBe(false);
        expect(validateChatPayload([]).ok).toBe(false);
        expect(validateMediaUpdatePayload({ audioEnabled: true }).ok).toBe(false);
    });

    it('validates and canonicalizes offer and answer descriptions', () => {
        const offerResult = validateSessionDescriptionPayload({
            payload: {
                targetParticipantId: 'target-id',
                description: {
                    type: SessionDescriptionTypes.OFFER,
                    sdp: MAXIMUM_SESSION_DESCRIPTION,
                    forgedField: 'ignored',
                },
            },
            expectedType: SessionDescriptionTypes.OFFER,
        });

        expect(offerResult.ok).toBe(true);
        expect(offerResult.value.description).toEqual({
            type: SessionDescriptionTypes.OFFER,
            sdp: MAXIMUM_SESSION_DESCRIPTION,
        });

        const wrongTypeResult = validateSessionDescriptionPayload({
            payload: {
                targetParticipantId: 'target-id',
                description: { type: SessionDescriptionTypes.ANSWER, sdp: 'valid-sdp' },
            },
            expectedType: SessionDescriptionTypes.OFFER,
        });

        expect(wrongTypeResult.errorCode).toBe(SocketErrorCodes.UNSUPPORTED_SIGNAL);
        expect(
            validateSessionDescriptionPayload({
                payload: {
                    targetParticipantId: 'target-id',
                    description: {
                        type: SessionDescriptionTypes.OFFER,
                        sdp: TOO_LONG_SESSION_DESCRIPTION,
                    },
                },
                expectedType: SessionDescriptionTypes.OFFER,
            }).ok,
        ).toBe(false);
    });

    it('validates and canonicalizes ICE candidates', () => {
        const validResult = validateIceCandidatePayload({
            targetParticipantId: 'target-id',
            candidate: {
                candidate: MAXIMUM_ICE_CANDIDATE,
                sdpMid: 'video',
                sdpMLineIndex: 0,
                usernameFragment: 'fragment',
                forgedField: 'ignored',
            },
        });

        expect(validResult).toEqual({
            ok: true,
            value: {
                targetParticipantId: 'target-id',
                candidate: {
                    candidate: MAXIMUM_ICE_CANDIDATE,
                    sdpMid: 'video',
                    sdpMLineIndex: 0,
                    usernameFragment: 'fragment',
                },
            },
        });
        expect(
            validateIceCandidatePayload({
                targetParticipantId: 'target-id',
                candidate: { candidate: TOO_LONG_ICE_CANDIDATE },
            }).ok,
        ).toBe(false);
        expect(
            validateIceCandidatePayload({
                targetParticipantId: 'target-id',
                candidate: { candidate: 'candidate', sdpMLineIndex: -1 },
            }).ok,
        ).toBe(false);
    });
});

