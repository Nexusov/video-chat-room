import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { createRoomSessionController } from './createRoomSessionController';

/** Connects React UI to one lifecycle-managed room session controller */
export const useRoomSession = ({ roomId, displayName }) => {
    const controller = useMemo(
        () =>
            createRoomSessionController({
                roomId,
                displayName,
            }),
        [displayName, roomId],
    );
    const snapshot = useSyncExternalStore(
        controller.subscribe,
        controller.getSnapshot,
        controller.getSnapshot,
    );

    useEffect(() => {
        controller.join();

        return () => {
            controller.destroy();
        };
    }, [controller]);

    return {
        status: snapshot.status,
        error: snapshot.error,
        selfParticipantId: snapshot.selfParticipantId,
        participants: snapshot.participants,
        messages: snapshot.messages,
        mediaState: snapshot.mediaState,
        mediaWarnings: snapshot.mediaWarnings,
        peerErrors: snapshot.peerErrors,
        localStream: controller.getLocalStream(),
        getRemoteStream: controller.getRemoteStream,
        join: controller.join,
        retry: controller.retry,
        leave: controller.leave,
        toggleMicrophone: controller.toggleMicrophone,
        toggleCamera: controller.toggleCamera,
        sendMessage: controller.sendMessage,
    };
};

