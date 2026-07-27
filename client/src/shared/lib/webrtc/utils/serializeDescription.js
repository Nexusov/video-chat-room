/** Converts a browser session description into a plain Socket.io payload */
export const serializeDescription = (description) => ({
    type: description.type,
    sdp: description.sdp,
});

