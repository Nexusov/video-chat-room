import { describe, expect, it, vi } from 'vitest';

import { MEDIA_KIND, MEDIA_WARNING_CODE } from '../../shared/config/constants';
import { createLocalMediaManager } from './createLocalMediaManager';

class FakeTrack {
  /** Creates a controllable MediaStreamTrack test double */
  constructor(kind, id = kind) {
    this.kind = kind;
    this.id = id;
    this.enabled = true;
    this.readyState = 'live';
    this.onended = null;
  }

  /** Stops this track without simulating a physical-device ended event */
  stop() {
    this.readyState = 'ended';
  }

  /** Simulates a physical device ending the active track */
  endFromDevice() {
    this.readyState = 'ended';
    this.onended?.();
  }
}

class FakeMediaStream {
  /** Creates a mutable stream test double from optional tracks */
  constructor(tracks = []) {
    this.tracks = [...tracks];
  }

  /** Adds one track to the stream */
  addTrack(track) {
    this.tracks.push(track);
  }

  /** Removes one track from the stream */
  removeTrack(track) {
    this.tracks = this.tracks.filter((currentTrack) => currentTrack !== track);
  }

  /** Returns all current stream tracks */
  getTracks() {
    return [...this.tracks];
  }

  /** Returns current audio tracks */
  getAudioTracks() {
    return this.tracks.filter(({ kind }) => kind === MEDIA_KIND.AUDIO);
  }

  /** Returns current video tracks */
  getVideoTracks() {
    return this.tracks.filter(({ kind }) => kind === MEDIA_KIND.VIDEO);
  }
}

describe('createLocalMediaManager', () => {
  it('requests microphone audio without automatic gain or noise suppression', async () => {
    const audioTrack = new FakeTrack(MEDIA_KIND.AUDIO);
    const mediaDevices = {
      getUserMedia: vi.fn(async () => new FakeMediaStream([audioTrack])),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });

    await manager.acquireTrack(MEDIA_KIND.AUDIO);

    expect(mediaDevices.getUserMedia).toHaveBeenCalledOnce();
    expect(mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: {
        autoGainControl: false,
        channelCount: { ideal: 1 },
        echoCancellation: true,
        noiseSuppression: false,
        sampleRate: { ideal: 48_000 },
      },
      video: false,
    });
  });

  it('retries microphone acquisition with relaxed constraints after an overconstrained error', async () => {
    const overconstrainedError = new Error('Unsupported audio constraint');
    overconstrainedError.name = 'OverconstrainedError';
    const audioTrack = new FakeTrack(MEDIA_KIND.AUDIO);
    const mediaDevices = {
      getUserMedia: vi
        .fn()
        .mockRejectedValueOnce(overconstrainedError)
        .mockResolvedValueOnce(new FakeMediaStream([audioTrack])),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });

    const acquiredTrack = await manager.acquireTrack(MEDIA_KIND.AUDIO);

    expect(acquiredTrack).toBe(audioTrack);
    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(mediaDevices.getUserMedia).toHaveBeenNthCalledWith(2, {
      audio: {
        autoGainControl: false,
        echoCancellation: true,
      },
      video: false,
    });
  });

  it.each(['NotAllowedError', 'NotFoundError', 'NotReadableError'])(
    'does not retry microphone acquisition after %s',
    async (errorName) => {
      const acquisitionError = new Error('Microphone is unavailable');
      acquisitionError.name = errorName;
      const mediaDevices = {
        getUserMedia: vi.fn().mockRejectedValue(acquisitionError),
      };
      const manager = createLocalMediaManager({
        mediaDevices,
        MediaStreamConstructor: FakeMediaStream,
      });

      const acquiredTrack = await manager.acquireTrack(MEDIA_KIND.AUDIO);

      expect(acquiredTrack).toBeNull();
      expect(mediaDevices.getUserMedia).toHaveBeenCalledOnce();
      expect(manager.getWarnings()).toEqual([
        expect.objectContaining({
          code: MEDIA_WARNING_CODE.AUDIO_UNAVAILABLE,
        }),
      ]);
    },
  );

  it('toggles the existing microphone track without acquiring another one', async () => {
    const audioTrack = new FakeTrack(MEDIA_KIND.AUDIO);
    const mediaDevices = {
      getUserMedia: vi.fn(async () => new FakeMediaStream([audioTrack])),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.acquireTrack(MEDIA_KIND.AUDIO);

    await manager.toggleAudio();

    expect(manager.getTrack(MEDIA_KIND.AUDIO)).toBe(audioTrack);
    expect(manager.getState().audioEnabled).toBe(false);

    await manager.toggleAudio();

    expect(manager.getTrack(MEDIA_KIND.AUDIO)).toBe(audioTrack);
    expect(manager.getState().audioEnabled).toBe(true);
    expect(mediaDevices.getUserMedia).toHaveBeenCalledOnce();
  });

  it('keeps joining possible when video acquisition fails', async () => {
    const audioTrack = new FakeTrack(MEDIA_KIND.AUDIO);
    const mediaDevices = {
      getUserMedia: vi.fn(async (constraints) => {
        if (constraints.video) {
          throw new Error('Camera denied');
        }

        return new FakeMediaStream([audioTrack]);
      }),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });

    const result = await manager.initialize();

    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(result.state).toEqual({ audioEnabled: true, videoEnabled: false });
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: MEDIA_WARNING_CODE.VIDEO_UNAVAILABLE }),
    ]);
  });

  it('stops and removes camera before reacquiring a fresh track', async () => {
    const firstVideoTrack = new FakeTrack(MEDIA_KIND.VIDEO, 'video-one');
    const secondVideoTrack = new FakeTrack(MEDIA_KIND.VIDEO, 'video-two');
    const videoTracks = [firstVideoTrack, secondVideoTrack];
    const mediaDevices = {
      getUserMedia: vi.fn(async (constraints) => {
        if (constraints.audio) {
          throw new Error('No microphone');
        }

        return new FakeMediaStream([videoTracks.shift()]);
      }),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });
    await manager.initialize();

    await manager.toggleVideo();

    expect(firstVideoTrack.readyState).toBe('ended');
    expect(manager.getTrack(MEDIA_KIND.VIDEO)).toBeNull();

    await manager.toggleVideo();

    expect(manager.getTrack(MEDIA_KIND.VIDEO)).toBe(secondVideoTrack);
    expect(manager.getState().videoEnabled).toBe(true);
  });

  it('handles device-ended and cleanup paths without publishing after stop', async () => {
    const audioTrack = new FakeTrack(MEDIA_KIND.AUDIO);
    const onStateChange = vi.fn();
    const onTrackEnded = vi.fn();
    const manager = createLocalMediaManager({
      mediaDevices: {
        getUserMedia: vi.fn(async (constraints) => {
          if (constraints.video) {
            throw new Error('No camera');
          }

          return new FakeMediaStream([audioTrack]);
        }),
      },
      MediaStreamConstructor: FakeMediaStream,
      onStateChange,
      onTrackEnded,
    });
    await manager.initialize();

    audioTrack.endFromDevice();

    expect(onTrackEnded).toHaveBeenCalledWith({
      kind: MEDIA_KIND.AUDIO,
      track: audioTrack,
    });
    expect(manager.getState().audioEnabled).toBe(false);
    const publishedStateCount = onStateChange.mock.calls.length;

    manager.stop();
    manager.stop();

    expect(onStateChange).toHaveBeenCalledTimes(publishedStateCount);
  });

  it('stops a track returned after the manager was disposed', async () => {
    let resolveAudioRequest;
    const mediaDevices = {
      getUserMedia: vi.fn((constraints) => {
        if (constraints.video) {
          return Promise.reject(new Error('No camera'));
        }

        return new Promise((resolve) => {
          resolveAudioRequest = resolve;
        });
      }),
    };
    const manager = createLocalMediaManager({
      mediaDevices,
      MediaStreamConstructor: FakeMediaStream,
    });
    const initializationPromise = manager.initialize();
    const lateAudioTrack = new FakeTrack(MEDIA_KIND.AUDIO);

    manager.stop();
    resolveAudioRequest(new FakeMediaStream([lateAudioTrack]));
    await initializationPromise;

    expect(lateAudioTrack.readyState).toBe('ended');
    expect(lateAudioTrack.onended).toBeNull();
    expect(manager.getTrack(MEDIA_KIND.AUDIO)).toBeNull();
  });
});
