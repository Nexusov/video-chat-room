import { describe, expect, it } from 'vitest';
import * as configBarrel from './index';
import * as legacyConstants from './constants';

describe('shared config exports', () => {
    it('keeps the legacy constants path and public barrel compatible', () => {
        expect(configBarrel.DISPLAY_NAME_MIN_LENGTH).toBe(2);
        expect(configBarrel.DISPLAY_NAME_MAX_LENGTH).toBe(30);
        expect(configBarrel.CHAT_MESSAGE_MAX_LENGTH).toBe(1_000);
        expect(configBarrel.ROOM_PARTICIPANT_LIMIT).toBe(4);
        expect(configBarrel.ROOM_SESSION_STATUS.ACTIVE).toBe('active');
        expect(legacyConstants).toMatchObject(configBarrel);
    });
});

