/** Converts a browser ICE candidate into a plain Socket.io payload */
export const serializeIceCandidate = (candidate) => {
    if (typeof candidate.toJSON === 'function') {
        return candidate.toJSON();
    }

    return {
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
        usernameFragment: candidate.usernameFragment,
    };
};

