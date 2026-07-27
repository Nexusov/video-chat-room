import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import styles from './ParticipantListItem.module.scss';

/** Displays one participant and their current media availability */
export const ParticipantListItem = ({ participantViewModel }) => {
  const { avatarLetter, participantLabel, microphone, camera } =
    participantViewModel;
  const microphoneClassName = microphone.enabled
    ? styles.enabled
    : styles.disabled;
  const cameraClassName = camera.enabled ? styles.enabled : styles.disabled;
  const MicrophoneIcon = microphone.enabled ? Mic : MicOff;
  const CameraIcon = camera.enabled ? Video : VideoOff;

  return (
    <li className={styles.participant}>
      <span aria-hidden="true" className={styles.avatar}>
        {avatarLetter}
      </span>
      <span className={styles.name}>{participantLabel}</span>
      <span className={styles.media}>
        <span
          aria-label={microphone.title}
          className={microphoneClassName}
          role="img"
          title={microphone.title}
        >
          <MicrophoneIcon className={styles.mediaIcon} />
        </span>
        <span
          aria-label={camera.title}
          className={cameraClassName}
          role="img"
          title={camera.title}
        >
          <CameraIcon className={styles.mediaIcon} />
        </span>
      </span>
    </li>
  );
};
