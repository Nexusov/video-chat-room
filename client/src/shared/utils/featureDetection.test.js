import { afterEach, describe, expect, it, vi } from 'vitest';

import { isWebRtcSupported } from './featureDetection';

/** Installs complete WebRTC constructor doubles for feature detection */
const installSupportedWebRtc = () => {
    class PeerConnection {}
    class RtpSender {}

    PeerConnection.prototype.addTransceiver = vi.fn();
    RtpSender.prototype.replaceTrack = vi.fn();
    vi.stubGlobal('RTCPeerConnection', PeerConnection);
    vi.stubGlobal('RTCRtpSender', RtpSender);
    vi.stubGlobal('MediaStream', class MediaStream {});

    return { PeerConnection, RtpSender };
};

describe('isWebRtcSupported', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('accepts a browser with every WebRTC primitive used by the room', () => {
        installSupportedWebRtc();

        expect(isWebRtcSupported()).toBe(true);
    });

    it('rejects a partial legacy implementation without transceivers', () => {
        const { PeerConnection } = installSupportedWebRtc();
        delete PeerConnection.prototype.addTransceiver;

        expect(isWebRtcSupported()).toBe(false);
    });

    it('rejects a partial implementation without sender track replacement', () => {
        const { RtpSender } = installSupportedWebRtc();
        delete RtpSender.prototype.replaceTrack;

        expect(isWebRtcSupported()).toBe(false);
    });
});

