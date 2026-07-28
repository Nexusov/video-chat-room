import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_SAMPLE_CENTER,
  SPEAKING_SAMPLE_INTERVAL_MILLISECONDS,
  SPEAKING_SILENCE_HOLD_MILLISECONDS,
} from '../constants';
import { useSpeakingDetection } from './useSpeakingDetection';

const ANALYSER_SAMPLE_COUNT = 4;
const SPEECH_SAMPLE_VALUE = 160;
const LIVE_TRACK_STATE = 'live';

let analyserSamples;
let scheduledAnimationFrame;
let animationFrameIdentifier;

const sourceNode = {
  connect: vi.fn(),
  disconnect: vi.fn(),
};

const analyserNode = {
  disconnect: vi.fn(),
  fftSize: 0,
  frequencyBinCount: ANALYSER_SAMPLE_COUNT,
  getByteTimeDomainData: vi.fn((samples) => {
    samples.set(analyserSamples);
  }),
  smoothingTimeConstant: 0,
};

class FakeAudioContext {
  static instances = [];

  /** Creates a controllable Web Audio context for the hook tests */
  constructor() {
    this.close = vi.fn().mockResolvedValue();
    this.createAnalyser = vi.fn(() => analyserNode);
    this.createMediaStreamSource = vi.fn(() => sourceNode);
    this.resume = vi.fn().mockResolvedValue();
    this.state = 'running';
    FakeAudioContext.instances.push(this);
  }
}

/** Creates a stream with one live audio track */
const createAudioStream = () => {
  const audioTrack = { readyState: LIVE_TRACK_STATE };

  return {
    getAudioTracks: vi.fn(() => [audioTrack]),
  };
};

/** Runs the latest requested animation frame at a controlled timestamp */
const runAnimationFrame = (timestamp) => {
  const animationFrameCallback = scheduledAnimationFrame;

  act(() => {
    animationFrameCallback(timestamp);
  });
};

describe('useSpeakingDetection', () => {
  beforeEach(() => {
    analyserSamples = new Uint8Array(ANALYSER_SAMPLE_COUNT).fill(
      AUDIO_SAMPLE_CENTER,
    );
    scheduledAnimationFrame = null;
    animationFrameIdentifier = 0;
    FakeAudioContext.instances = [];
    sourceNode.connect.mockClear();
    sourceNode.disconnect.mockClear();
    analyserNode.disconnect.mockClear();
    analyserNode.getByteTimeDomainData.mockClear();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback) => {
        scheduledAnimationFrame = callback;
        animationFrameIdentifier += 1;

        return animationFrameIdentifier;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('activates on speech and waits through short silence before clearing', () => {
    const stream = createAudioStream();
    const { result } = renderHook(() =>
      useSpeakingDetection({ stream, audioEnabled: true }),
    );

    analyserSamples.fill(SPEECH_SAMPLE_VALUE);
    runAnimationFrame(SPEAKING_SAMPLE_INTERVAL_MILLISECONDS);

    expect(result.current).toBe(true);

    analyserSamples.fill(AUDIO_SAMPLE_CENTER);
    const silenceStartTimestamp = SPEAKING_SAMPLE_INTERVAL_MILLISECONDS * 2;
    runAnimationFrame(silenceStartTimestamp);
    runAnimationFrame(
      silenceStartTimestamp + SPEAKING_SILENCE_HOLD_MILLISECONDS - 1,
    );

    expect(result.current).toBe(true);

    runAnimationFrame(
      silenceStartTimestamp +
        SPEAKING_SILENCE_HOLD_MILLISECONDS +
        SPEAKING_SAMPLE_INTERVAL_MILLISECONDS,
    );

    expect(result.current).toBe(false);
  });

  it('does not create Web Audio resources without an enabled live track', () => {
    const stream = createAudioStream();
    const { result, rerender } = renderHook(
      ({ audioEnabled }) => useSpeakingDetection({ stream, audioEnabled }),
      { initialProps: { audioEnabled: false } },
    );

    expect(result.current).toBe(false);
    expect(FakeAudioContext.instances).toHaveLength(0);

    stream.getAudioTracks.mockReturnValue([{ readyState: 'ended' }]);
    rerender({ audioEnabled: true });

    expect(result.current).toBe(false);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('releases its animation frame and Web Audio graph on unmount', () => {
    const stream = createAudioStream();
    const { unmount } = renderHook(() =>
      useSpeakingDetection({ stream, audioEnabled: true }),
    );
    const [audioContext] = FakeAudioContext.instances;
    const lateAnimationFrame = scheduledAnimationFrame;

    unmount();

    expect(cancelAnimationFrame).toHaveBeenCalledWith(animationFrameIdentifier);
    expect(sourceNode.disconnect).toHaveBeenCalledOnce();
    expect(analyserNode.disconnect).toHaveBeenCalledOnce();
    expect(audioContext.close).toHaveBeenCalledOnce();

    lateAnimationFrame(SPEAKING_SAMPLE_INTERVAL_MILLISECONDS);

    expect(requestAnimationFrame).toHaveBeenCalledOnce();
  });
});
