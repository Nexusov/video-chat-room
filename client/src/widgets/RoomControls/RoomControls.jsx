import { useEffect, useRef, useState } from 'react';
import cn from 'classnames';
import { Button } from '../../shared/ui/Button';
import { ROOM_CONTROL_ACTION, ROOM_CONTROL_TEXT } from './constants';
import { usePendingRoomAction } from './hooks/usePendingRoomAction';
import { copyRoomLink } from './utils/copyRoomLink';
import styles from './RoomControls.module.scss';

/** Room actions for local media, invitation, sound, and leaving */
export const RoomControls = ({
    mediaState,
    onToggleMicrophone,
    onToggleCamera,
    onLeave,
    showEnableSound,
    onEnableSound,
}) => {
    const mountedReference = useRef(true);
    const [copyStatus, setCopyStatus] = useState('');
    const { actionError, isActionPending, runPendingAction } = usePendingRoomAction();
    const microphoneLabel = mediaState.audioEnabled ? 'Выключить микрофон' : 'Включить микрофон';
    const cameraLabel = mediaState.videoEnabled ? 'Выключить камеру' : 'Включить камеру';
    const statusMessage = actionError || copyStatus;

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const handleMicrophoneClick = () => {
        void runPendingAction({
            actionName: ROOM_CONTROL_ACTION.MICROPHONE,
            action: onToggleMicrophone,
        });
    };

    const handleCameraClick = () => {
        void runPendingAction({
            actionName: ROOM_CONTROL_ACTION.CAMERA,
            action: onToggleCamera,
        });
    };

    const handleCopyLink = async () => {
        const wasCopied = await copyRoomLink({ text: window.location.href });

        if (!mountedReference.current) {
            return;
        }

        setCopyStatus(wasCopied ? ROOM_CONTROL_TEXT.COPY_SUCCESS : ROOM_CONTROL_TEXT.COPY_FAILED);
    };

    const handleLeave = () => {
        void runPendingAction({
            actionName: ROOM_CONTROL_ACTION.LEAVE,
            action: onLeave,
        });
    };

    return (
        <div aria-label="Управление комнатой" className={styles.wrapper}>
            <div className={styles.controls}>
                <Button
                    aria-pressed={!mediaState.audioEnabled}
                    className={cn(styles.control, {
                        [styles.disabledControl]: !mediaState.audioEnabled,
                    })}
                    disabled={isActionPending}
                    onClick={handleMicrophoneClick}
                    variant="secondary"
                >
                    {microphoneLabel}
                </Button>
                <Button
                    aria-pressed={!mediaState.videoEnabled}
                    className={cn(styles.control, {
                        [styles.disabledControl]: !mediaState.videoEnabled,
                    })}
                    disabled={isActionPending}
                    onClick={handleCameraClick}
                    variant="secondary"
                >
                    {cameraLabel}
                </Button>
                {showEnableSound ? <Button onClick={onEnableSound}>Включить звук</Button> : null}
                <Button onClick={handleCopyLink} variant="secondary">
                    Скопировать ссылку
                </Button>
                <Button disabled={isActionPending} onClick={handleLeave} variant="danger">
                    Выйти
                </Button>
            </div>
            <span aria-live="polite" className={styles.copyStatus}>
                {statusMessage}
            </span>
        </div>
    );
};

