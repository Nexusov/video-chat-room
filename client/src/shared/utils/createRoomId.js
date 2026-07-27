/** Creates a URL-safe room identifier without persisting it in browser storage */
export const createRoomId = () => globalThis.crypto.randomUUID();

