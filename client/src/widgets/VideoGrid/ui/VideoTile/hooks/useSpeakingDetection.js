import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AUDIO_SAMPLE_CENTER,
  SPEAKING_ANALYSER_FFT_SIZE,
  SPEAKING_ANALYSER_SMOOTHING,
  SPEAKING_SAMPLE_INTERVAL_MILLISECONDS,
  SPEAKING_SILENCE_HOLD_MILLISECONDS,
  SPEAKING_START_THRESHOLD,
  SPEAKING_STOP_THRESHOLD,
} from '../constants';

/** Returns the browser-specific Web Audio context constructor when available */
const getAudioContextConstructor = () => {
  return globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null;
};

/** Returns the first audio track without assuming a real MediaStream in tests */
const getAudioTrack = (stream) => {
  if (typeof stream?.getAudioTracks !== 'function') {
    return null;
  }

  return (
    stream.getAudioTracks().find(({ readyState }) => readyState !== 'ended') ??
    null
  );
};

/** Calculates the normalized root mean square level of time-domain samples */
const calculateSignalLevel = (samples) => {
  let squaredAmplitudeSum = 0;

  for (const sampleValue of samples) {
    const normalizedAmplitude =
      (sampleValue - AUDIO_SAMPLE_CENTER) / AUDIO_SAMPLE_CENTER;
    squaredAmplitudeSum += normalizedAmplitude * normalizedAmplitude;
  }

  return Math.sqrt(squaredAmplitudeSum / samples.length);
};

/** Runs a Web Audio promise operation without leaking a rejected promise */
const runAudioContextOperation = ({ operation, failureMessage }) => {
  try {
    Promise.resolve(operation()).catch((error) => {
      console.warn(failureMessage, error);
    });
  } catch (error) {
    console.warn(failureMessage, error);
  }
};

/** Detects sustained voice activity from one participant audio track */
export const useSpeakingDetection = ({ stream, audioEnabled }) => {
  const [speakingDetectionSession, setSpeakingDetectionSession] =
    useState(null);
  const isSpeakingReference = useRef(false);
  const audioTrack = getAudioTrack(stream);
  const hasActiveAudioTrack = Boolean(
    audioEnabled && audioTrack && audioTrack.readyState !== 'ended',
  );
  const detectionSession = useMemo(
    () => ({ audioTrack, hasActiveAudioTrack, stream }),
    [audioTrack, hasActiveAudioTrack, stream],
  );

  useEffect(() => {
    const AudioContextConstructor = getAudioContextConstructor();
    isSpeakingReference.current = false;

    if (!hasActiveAudioTrack || !AudioContextConstructor) {
      return;
    }

    let audioContext;
    let analyserNode;
    let sourceNode;

    try {
      audioContext = new AudioContextConstructor();
      analyserNode = audioContext.createAnalyser();
      sourceNode = audioContext.createMediaStreamSource(stream);
      analyserNode.fftSize = SPEAKING_ANALYSER_FFT_SIZE;
      analyserNode.smoothingTimeConstant = SPEAKING_ANALYSER_SMOOTHING;
      sourceNode.connect(analyserNode);
    } catch (error) {
      console.warn('Failed to initialize speaking detection', error);

      if (audioContext) {
        runAudioContextOperation({
          operation: () => audioContext.close(),
          failureMessage: 'Failed to close speaking detection audio context',
        });
      }

      return;
    }

    const samples = new Uint8Array(analyserNode.frequencyBinCount);
    let animationFrameId = null;
    let effectActive = true;
    let lastSampleTimestamp = 0;
    let silenceStartedTimestamp = null;

    /** Retries a suspended audio context after the next user interaction */
    const handleUserInteraction = () => {
      if (audioContext.state !== 'suspended') {
        return;
      }

      runAudioContextOperation({
        operation: () => audioContext.resume(),
        failureMessage: 'Failed to resume speaking detection audio context',
      });
    };

    /** Updates React only when the participant crosses a speaking boundary */
    const updateSpeakingState = (nextSpeakingState) => {
      const shouldUpdateState =
        effectActive && isSpeakingReference.current !== nextSpeakingState;

      if (!shouldUpdateState) {
        return;
      }

      isSpeakingReference.current = nextSpeakingState;
      setSpeakingDetectionSession(nextSpeakingState ? detectionSession : null);
    };

    /** Samples the participant audio level with hysteresis against visual flicker */
    const analyseAudioLevel = (timestamp) => {
      if (!effectActive) {
        return;
      }

      animationFrameId = requestAnimationFrame(analyseAudioLevel);

      const elapsedSinceLastSample = timestamp - lastSampleTimestamp;

      if (elapsedSinceLastSample < SPEAKING_SAMPLE_INTERVAL_MILLISECONDS) {
        return;
      }

      lastSampleTimestamp = timestamp;
      analyserNode.getByteTimeDomainData(samples);
      const signalLevel = calculateSignalLevel(samples);

      if (signalLevel >= SPEAKING_START_THRESHOLD) {
        silenceStartedTimestamp = null;
        updateSpeakingState(true);

        return;
      }

      if (!isSpeakingReference.current) {
        return;
      }

      if (signalLevel > SPEAKING_STOP_THRESHOLD) {
        silenceStartedTimestamp = null;

        return;
      }

      if (silenceStartedTimestamp === null) {
        silenceStartedTimestamp = timestamp;

        return;
      }

      const silenceDuration = timestamp - silenceStartedTimestamp;

      if (silenceDuration < SPEAKING_SILENCE_HOLD_MILLISECONDS) {
        return;
      }

      updateSpeakingState(false);
    };

    runAudioContextOperation({
      operation: () => audioContext.resume(),
      failureMessage: 'Failed to resume speaking detection audio context',
    });
    document.addEventListener('pointerdown', handleUserInteraction);
    document.addEventListener('keydown', handleUserInteraction);
    animationFrameId = requestAnimationFrame(analyseAudioLevel);

    return () => {
      effectActive = false;

      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }

      sourceNode.disconnect();
      analyserNode.disconnect();
      document.removeEventListener('pointerdown', handleUserInteraction);
      document.removeEventListener('keydown', handleUserInteraction);
      runAudioContextOperation({
        operation: () => audioContext.close(),
        failureMessage: 'Failed to close speaking detection audio context',
      });
    };
  }, [detectionSession, hasActiveAudioTrack, stream]);

  return hasActiveAudioTrack && speakingDetectionSession === detectionSession;
};
