/** Detects every native WebRTC primitive required by the room implementation */
export const isWebRtcSupported = () => {
    const PeerConnectionConstructor = globalThis.RTCPeerConnection;
    const RtpSenderConstructor = globalThis.RTCRtpSender;
    const hasPeerConnection = typeof PeerConnectionConstructor === 'function';
    const hasMediaStream = typeof globalThis.MediaStream === 'function';
    const hasTransceiver =
        typeof PeerConnectionConstructor?.prototype?.addTransceiver === 'function';
    const hasTrackReplacement = typeof RtpSenderConstructor?.prototype?.replaceTrack === 'function';

    return hasPeerConnection && hasMediaStream && hasTransceiver && hasTrackReplacement;
};

/** Detects whether the browser can request local media tracks */
export const isMediaDevicesSupported = () =>
    typeof globalThis.navigator?.mediaDevices?.getUserMedia === 'function';

