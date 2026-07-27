/** Stops and detaches every track owned by a discarded media stream */
export const stopMediaStream = (stream) => {
    stream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
    });
};

