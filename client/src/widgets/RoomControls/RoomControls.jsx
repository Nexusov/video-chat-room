import { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { Button } from '../../shared/ui/Button';
import styles from './RoomControls.module.scss';

/** Copies text using a temporary selection when Clipboard API is unavailable. */
const copyTextWithSelection = (text) => {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.append(textArea);
    textArea.select();
    const wasCopied = document.execCommand('copy');
    textArea.remove();

    return wasCopied;
};

/** Room actions for local media, invitation, sound, and leaving. */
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
    const [pendingAction, setPendingAction] = useState('');
    const microphoneLabel = mediaState.audioEnabled ? 'Выключить микрофон' : 'Включить микрофон';
    const cameraLabel = mediaState.videoEnabled ? 'Выключить камеру' : 'Включить камеру';

    useEffect(() => {
        mountedReference.current = true;

        return () => {
            mountedReference.current = false;
        };
    }, []);

    const runMediaAction = async ({ actionName, action }) => {
        setPendingAction(actionName);

        try {
            await action();
        } finally {
            if (mountedReference.current) {
                setPendingAction('');
            }
        }
    };

    const handleMicrophoneClick = () => {
        runMediaAction({
            actionName: 'microphone',
            action: onToggleMicrophone,
        });
    };

    const handleCameraClick = () => {
        runMediaAction({
            actionName: 'camera',
            action: onToggleCamera,
        });
    };

    const handleCopyLink = async () => {
        try {
            let wasCopied = false;

            if (navigator.clipboard?.writeText) {
                try {
                    await navigator.clipboard.writeText(window.location.href);
                    wasCopied = true;
                } catch {
                    wasCopied = copyTextWithSelection(window.location.href);
                }
            } else {
                wasCopied = copyTextWithSelection(window.location.href);
            }

            if (!wasCopied) {
                throw new Error('copy_failed');
            }

            if (mountedReference.current) {
                setCopyStatus('Ссылка скопирована');
            }
        } catch {
            if (mountedReference.current) {
                setCopyStatus('Не удалось скопировать ссылку');
            }
        }
    };

    const handleLeave = () =>
        runMediaAction({
            actionName: 'leave',
            action: onLeave,
        });

    const isActionPending = Boolean(pendingAction);

    return (
        <div aria-label="Управление комнатой" className={styles.wrapper}>
            <div className={styles.controls}>
                <Button
                    aria-pressed={!mediaState.audioEnabled}
                    className={classNames(styles.control, {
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
                    className={classNames(styles.control, {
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
                {copyStatus}
            </span>
        </div>
    );
};

