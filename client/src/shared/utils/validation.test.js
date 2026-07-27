import { describe, expect, it } from 'vitest';

import {
    CHAT_MESSAGE_MAX_LENGTH,
    DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_MIN_LENGTH,
} from '../config/constants';
import { formatLocalTime } from './formatLocalTime';
import { validateChatMessage, validateDisplayName, validateRoomId } from './validation';

describe('client validators', () => {
    it('trims and accepts Unicode display names', () => {
        expect(validateDisplayName('  Анна-Мария  ')).toEqual({
            isValid: true,
            value: 'Анна-Мария',
            error: null,
        });
    });

    it('rejects empty, malformed, and oversized display names', () => {
        expect(validateDisplayName('   ').isValid).toBe(false);
        expect(validateDisplayName('а'.repeat(DISPLAY_NAME_MIN_LENGTH - 1))).toEqual({
            isValid: false,
            value: 'а',
            error: `Имя должно содержать от ${DISPLAY_NAME_MIN_LENGTH} до ${DISPLAY_NAME_MAX_LENGTH} символов.`,
        });
        expect(validateDisplayName('Анна@').isValid).toBe(false);
        expect(validateDisplayName('а'.repeat(DISPLAY_NAME_MAX_LENGTH + 1)).isValid).toBe(false);
    });

    it('accepts exact display-name length boundaries', () => {
        expect(validateDisplayName('а'.repeat(DISPLAY_NAME_MIN_LENGTH)).isValid).toBe(true);
        expect(validateDisplayName('а'.repeat(DISPLAY_NAME_MAX_LENGTH)).isValid).toBe(true);
    });

    it('counts Unicode code points consistently with the server', () => {
        const emojiMessage = '😀'.repeat(CHAT_MESSAGE_MAX_LENGTH);

        expect(validateChatMessage(emojiMessage).isValid).toBe(true);
        expect(validateChatMessage(`${emojiMessage}😀`).isValid).toBe(false);
    });

    it('rejects blank messages and invalid room identifiers', () => {
        expect(validateChatMessage('\n  ').isValid).toBe(false);
        expect(validateRoomId('room/unsafe').isValid).toBe(false);
        expect(validateRoomId('room_safe-01').isValid).toBe(true);
    });
});

describe('formatLocalTime', () => {
    it('formats an epoch value as local HH:MM', () => {
        const localTimestamp = new Date(2026, 0, 2, 9, 5).getTime();

        expect(formatLocalTime({ timestamp: localTimestamp, locale: 'ru-RU' })).toBe('09:05');
    });

    it('returns an empty string for an invalid timestamp', () => {
        expect(formatLocalTime({ timestamp: 'not-a-date' })).toBe('');
    });
});

