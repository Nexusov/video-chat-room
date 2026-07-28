import { describe, expect, it } from 'vitest';
import { SocketErrorCodes } from '../src/constants/socketEvents.js';
import { createRoomService } from '../src/services/roomService.js';

const ROOM_ID = 'room-1';
const ROOM_CAPACITY = 4;
const INITIAL_TIMESTAMP = 1_785_171_600_000;

/** Creates canonical room join values for a participant number */
const createJoinValues = (participantNumber, roomId = ROOM_ID) => {
  return {
    roomId,
    participantId: `participant-${participantNumber}`,
    displayName: `Участник ${participantNumber}`,
    audioEnabled: true,
    videoEnabled: true,
  };
};

describe('room service', () => {
  it('creates a room on first join and adds a canonical participant', () => {
    const roomService = createRoomService({ now: () => INITIAL_TIMESTAMP });
    const joinResult = roomService.joinRoom(createJoinValues(1));

    expect(joinResult.ok).toBe(true);
    expect(joinResult.existingParticipants).toEqual([]);
    expect(joinResult.participants).toEqual([
      {
        id: 'participant-1',
        displayName: 'Участник 1',
        audioEnabled: true,
        videoEnabled: true,
      },
    ]);
    expect(joinResult.messages).toHaveLength(1);
    expect(roomService.getRoomCount()).toBe(1);
  });

  it('adds and removes participants while keeping an occupied room', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1));
    roomService.joinRoom(createJoinValues(2));

    const removalResult = roomService.removeParticipant('participant-1');
    const roomSnapshot = roomService.getRoomSnapshot(ROOM_ID);

    expect(removalResult.removed).toBe(true);
    expect(removalResult.participants).toHaveLength(1);
    expect(roomSnapshot.participants).toHaveLength(1);
    expect(roomSnapshot.systemMessages).toHaveLength(3);
  });

  it('enforces the four-participant limit synchronously', () => {
    const roomService = createRoomService();

    for (
      let participantNumber = 1;
      participantNumber <= ROOM_CAPACITY;
      participantNumber += 1
    ) {
      expect(roomService.joinRoom(createJoinValues(participantNumber)).ok).toBe(
        true,
      );
    }

    const rejectedJoin = roomService.joinRoom(
      createJoinValues(ROOM_CAPACITY + 1),
    );

    expect(rejectedJoin).toEqual({
      ok: false,
      errorCode: SocketErrorCodes.ROOM_FULL,
    });
    expect(roomService.getRoomSnapshot(ROOM_ID).participants).toHaveLength(
      ROOM_CAPACITY,
    );
  });

  it('admits exactly one of two synchronous attempts for the final slot', () => {
    const roomService = createRoomService();
    const initiallyOccupiedSlots = ROOM_CAPACITY - 1;

    for (
      let participantNumber = 1;
      participantNumber <= initiallyOccupiedSlots;
      participantNumber += 1
    ) {
      roomService.joinRoom(createJoinValues(participantNumber));
    }

    const firstAttempt = roomService.joinRoom(createJoinValues(ROOM_CAPACITY));
    const secondAttempt = roomService.joinRoom(
      createJoinValues(ROOM_CAPACITY + 1),
    );
    const successfulAttempts = [firstAttempt, secondAttempt].filter(
      ({ ok }) => ok,
    );

    expect(successfulAttempts).toHaveLength(1);
    expect(roomService.getRoomSnapshot(ROOM_ID).participants).toHaveLength(
      ROOM_CAPACITY,
    );
  });

  it('prevents one socket from joining twice', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1));

    const repeatedJoin = roomService.joinRoom(
      createJoinValues(1, 'another-room'),
    );

    expect(repeatedJoin.errorCode).toBe(SocketErrorCodes.ALREADY_JOINED);
    expect(roomService.getRoomCount()).toBe(1);
  });

  it('deletes the empty room and all of its history', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1));
    roomService.addUserMessage({
      participantId: 'participant-1',
      text: 'До выхода',
    });

    roomService.removeParticipant('participant-1');

    expect(roomService.getRoomSnapshot(ROOM_ID)).toBeNull();
    expect(roomService.getRoomCount()).toBe(0);

    const freshJoin = roomService.joinRoom(createJoinValues(2));

    expect(freshJoin.messages).toHaveLength(1);
    expect(freshJoin.messages[0].kind).toBe('system');
  });

  it('merges separate user and system histories by shared sequence', () => {
    let currentTimestamp = INITIAL_TIMESTAMP;
    const roomService = createRoomService({
      now: () => {
        const timestamp = currentTimestamp;
        currentTimestamp += 1;

        return timestamp;
      },
    });
    roomService.joinRoom(createJoinValues(1));
    roomService.addUserMessage({
      participantId: 'participant-1',
      text: 'Первое сообщение',
    });
    roomService.joinRoom(createJoinValues(2));
    roomService.addUserMessage({
      participantId: 'participant-2',
      text: 'Второе сообщение',
    });

    const roomSnapshot = roomService.getRoomSnapshot(ROOM_ID);

    expect(roomSnapshot.userMessages).toHaveLength(2);
    expect(roomSnapshot.systemMessages).toHaveLength(2);
    expect(roomSnapshot.messages.map(({ sequence }) => sequence)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(roomSnapshot.messages.map(({ createdAt }) => createdAt)).toEqual([
      INITIAL_TIMESTAMP,
      INITIAL_TIMESTAMP + 1,
      INITIAL_TIMESTAMP + 2,
      INITIAL_TIMESTAMP + 3,
    ]);
  });

  it('makes repeated removal idempotent', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1));

    expect(roomService.removeParticipant('participant-1').removed).toBe(true);
    expect(roomService.removeParticipant('participant-1')).toEqual({
      removed: false,
    });
  });

  it('rolls back a failed socket join without a false leave message', () => {
    const roomService = createRoomService();
    const firstJoin = roomService.joinRoom(createJoinValues(1));

    expect(
      roomService.rollbackJoin({
        participantId: 'participant-1',
        systemMessageId: firstJoin.systemMessage.id,
      }),
    ).toBe(true);
    expect(roomService.getRoomSnapshot(ROOM_ID)).toBeNull();
    expect(roomService.getRoomCount()).toBe(0);
  });

  it('updates media and validates signaling membership from canonical state', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1, 'first-room'));
    roomService.joinRoom(createJoinValues(2, 'first-room'));
    roomService.joinRoom(createJoinValues(3, 'second-room'));

    const updateResult = roomService.updateParticipantMedia({
      participantId: 'participant-1',
      audioEnabled: false,
      videoEnabled: false,
    });

    expect(updateResult.participant.audioEnabled).toBe(false);
    expect(
      roomService.findSignalingTarget({
        sourceParticipantId: 'participant-1',
        targetParticipantId: 'participant-2',
      }).ok,
    ).toBe(true);
    expect(
      roomService.findSignalingTarget({
        sourceParticipantId: 'participant-1',
        targetParticipantId: 'participant-3',
      }).errorCode,
    ).toBe(SocketErrorCodes.CROSS_ROOM_SIGNALING);
  });

  it('returns current detached join data for an active participant', () => {
    const roomService = createRoomService();
    roomService.joinRoom(createJoinValues(1));
    roomService.joinRoom(createJoinValues(2));
    roomService.updateParticipantMedia({
      participantId: 'participant-1',
      audioEnabled: true,
      videoEnabled: false,
    });

    const joinSnapshot = roomService.getJoinSnapshot('participant-2');

    expect(joinSnapshot.existingParticipants).toEqual([
      expect.objectContaining({
        id: 'participant-1',
        videoEnabled: false,
      }),
    ]);
    expect(joinSnapshot.participants).toHaveLength(2);

    roomService.removeParticipant('participant-2');

    expect(roomService.getJoinSnapshot('participant-2')).toBeNull();
  });
});
