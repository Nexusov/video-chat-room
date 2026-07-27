import { useEffect, useRef, useState } from 'react';
import { ROOM_CONTROL_TEXT } from '../constants';

/** Tracks one pending room action and safely absorbs rejected UI promises */
export const usePendingRoomAction = () => {
    const mountedReference = useRef(true);
    const [pendingAction, setPendingAction] = useState('');
    const [actionError, setActionError] = useState('');

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const runPendingAction = async ({ actionName, action }) => {
        setPendingAction(actionName);
        setActionError('');

        try {
            await action();
        } catch {
            if (mountedReference.current) {
                setActionError(ROOM_CONTROL_TEXT.ACTION_FAILED);
            }
        } finally {
            if (mountedReference.current) {
                setPendingAction('');
            }
        }
    };

    return {
        actionError,
        isActionPending: Boolean(pendingAction),
        runPendingAction,
    };
};

