import { memo, useCallback, useEffect, useRef, useState } from 'react';
import cn from 'classnames';
import { Mic, MicOff, Share2, Video, VideoOff } from 'lucide-react';
import { Button } from '../../shared/ui/Button';
import { ROOM_CONTROL_ACTION, ROOM_CONTROL_TEXT } from './constants';
import { usePendingRoomAction } from './hooks/usePendingRoomAction';
import { copyRoomLink } from './utils/copyRoomLink';
import styles from './RoomControls.module.scss';

/** Renders one memoized microphone or camera toggle */
const MediaToggleButtonComponent = ({
    enabled,
    enabledLabel,
    disabledLabel,
    EnabledIcon,
    DisabledIcon,
    isActionPending,
    onClick,
}) => {
    const isMediaDisabled = !enabled;
    const label = enabled ? enabledLabel : disabledLabel;
    const MediaIcon = isMediaDisabled ? DisabledIcon : EnabledIcon;

    return (
        <Button
            aria-label={label}
            aria-pressed={isMediaDisabled}
            className={cn(styles.control, styles.nonFadingControl, {
                [styles.disabledControl]: isMediaDisabled,
            })}
            disabled={isActionPending}
            onClick={onClick}
            title={label}
            variant="secondary"
        >
            <MediaIcon className={styles.controlIcon} />
        </Button>
    );
};

/** Memoized media toggle that updates only when its own state changes */
const MediaToggleButton = memo(MediaToggleButtonComponent);

/** Room actions for local media, invitation, sound, and leaving */
const RoomControlsComponent = ({
    className = '',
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
    const statusMessage = actionError || copyStatus;
    const wrapperClassName = cn(styles.wrapper, className);

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const handleMicrophoneClick = useCallback(() => {
        runPendingAction({
            actionName: ROOM_CONTROL_ACTION.MICROPHONE,
            action: onToggleMicrophone,
        });
    }, [onToggleMicrophone, runPendingAction]);

    const handleCameraClick = useCallback(() => {
        runPendingAction({
            actionName: ROOM_CONTROL_ACTION.CAMERA,
            action: onToggleCamera,
        });
    }, [onToggleCamera, runPendingAction]);

    const handleCopyLink = useCallback(async () => {
        const wasCopied = await copyRoomLink({ text: window.location.href });

        if (!mountedReference.current) {
            return;
        }

        setCopyStatus(wasCopied ? ROOM_CONTROL_TEXT.COPY_SUCCESS : ROOM_CONTROL_TEXT.COPY_FAILED);
    }, []);

    const handleLeave = useCallback(() => {
        runPendingAction({
            actionName: ROOM_CONTROL_ACTION.LEAVE,
            action: onLeave,
        });
    }, [onLeave, runPendingAction]);

    return (
        <div aria-label="Управление комнатой" className={wrapperClassName}>
            <div className={styles.controls}>
                <MediaToggleButton
                    DisabledIcon={MicOff}
                    EnabledIcon={Mic}
                    disabledLabel={ROOM_CONTROL_TEXT.ENABLE_MICROPHONE}
                    enabled={mediaState.audioEnabled}
                    enabledLabel={ROOM_CONTROL_TEXT.DISABLE_MICROPHONE}
                    isActionPending={isActionPending}
                    onClick={handleMicrophoneClick}
                />
                <MediaToggleButton
                    DisabledIcon={VideoOff}
                    EnabledIcon={Video}
                    disabledLabel={ROOM_CONTROL_TEXT.ENABLE_CAMERA}
                    enabled={mediaState.videoEnabled}
                    enabledLabel={ROOM_CONTROL_TEXT.DISABLE_CAMERA}
                    isActionPending={isActionPending}
                    onClick={handleCameraClick}
                />
                {showEnableSound ? <Button onClick={onEnableSound}>Включить звук</Button> : null}
                <Button onClick={handleCopyLink} variant="secondary">
                    <Share2 className={styles.controlIcon} />
                    <span>Поделиться</span>
                </Button>
                <Button
                    className={styles.nonFadingControl}
                    disabled={isActionPending}
                    onClick={handleLeave}
                    variant="danger"
                >
                    Выйти
                </Button>
            </div>
            <span aria-live="polite" className={styles.copyStatus}>
                {statusMessage}
            </span>
        </div>
    );
};

/** Memoized room controls that skip unrelated room-page renders */
export const RoomControls = memo(RoomControlsComponent);
