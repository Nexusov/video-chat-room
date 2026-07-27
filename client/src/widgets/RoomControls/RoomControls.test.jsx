import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomControls } from './RoomControls';
import styles from './RoomControls.module.scss';

const ACTIONS = {
  onToggleMicrophone: vi.fn().mockResolvedValue({ ok: true }),
  onToggleCamera: vi.fn().mockResolvedValue({ ok: true }),
  onLeave: vi.fn().mockResolvedValue({ ok: true }),
  onEnableSound: vi.fn().mockResolvedValue(),
};

/** Renders room controls with enabled local media by default */
const renderRoomControls = (controlProps = {}) =>
  render(
    <RoomControls
      {...ACTIONS}
      mediaState={{ audioEnabled: true, videoEnabled: true }}
      showEnableSound={false}
      {...controlProps}
    />,
  );

describe('RoomControls', () => {
  beforeEach(() => {
    Object.values(ACTIONS).forEach((action) => action.mockClear());
  });

  it('renders icon-only controls for enabled media', () => {
    renderRoomControls();

    const microphoneButton = screen.getByRole('button', {
      name: 'Выключить микрофон',
    });
    const cameraButton = screen.getByRole('button', {
      name: 'Выключить камеру',
    });

    expect(microphoneButton).toHaveTextContent('');
    expect(microphoneButton.querySelector('.lucide-mic')).toBeInTheDocument();
    expect(cameraButton).toHaveTextContent('');
    expect(cameraButton.querySelector('.lucide-video')).toBeInTheDocument();
  });

  it('shows actual disabled media states', () => {
    renderRoomControls({
      mediaState: { audioEnabled: false, videoEnabled: false },
    });

    const microphoneButton = screen.getByRole('button', {
      name: 'Включить микрофон',
    });
    const cameraButton = screen.getByRole('button', {
      name: 'Включить камеру',
    });

    expect(microphoneButton).toHaveAttribute('aria-pressed', 'true');
    expect(microphoneButton).toHaveAttribute('title', 'Включить микрофон');
    expect(microphoneButton).toHaveTextContent('');
    expect(
      microphoneButton.querySelector('.lucide-mic-off'),
    ).toBeInTheDocument();
    expect(cameraButton).toHaveAttribute('aria-pressed', 'true');
    expect(cameraButton).toHaveAttribute('title', 'Включить камеру');
    expect(cameraButton).toHaveTextContent('');
    expect(cameraButton.querySelector('.lucide-video-off')).toBeInTheDocument();
  });

  it('keeps async controls visually stable while a media action is pending', async () => {
    let resolveMicrophoneToggle;
    const onToggleMicrophone = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveMicrophoneToggle = resolve;
        }),
    );
    renderRoomControls({ onToggleMicrophone });

    const microphoneButton = screen.getByRole('button', {
      name: 'Выключить микрофон',
    });
    const cameraButton = screen.getByRole('button', {
      name: 'Выключить камеру',
    });
    const leaveButton = screen.getByRole('button', { name: 'Выйти' });

    fireEvent.click(microphoneButton);

    [microphoneButton, cameraButton, leaveButton].forEach((button) => {
      expect(button).toBeDisabled();
      expect(button).toHaveClass(styles.nonFadingControl);
    });

    resolveMicrophoneToggle({ ok: true });

    await waitFor(() => {
      expect(microphoneButton).toBeEnabled();
    });
  });

  it('confirms copying the current room URL', async () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderRoomControls();

    const shareButton = screen.getByRole('button', { name: 'Поделиться' });

    expect(shareButton.querySelector('.lucide-share-2')).toBeInTheDocument();
    fireEvent.click(shareButton);

    await waitFor(() => {
      expect(screen.getByText('Ссылка скопирована')).toBeVisible();
    });
    expect(writeText).toHaveBeenCalledWith(window.location.href);
  });

  it('provides the autoplay recovery action', () => {
    renderRoomControls({ showEnableSound: true });

    fireEvent.click(screen.getByRole('button', { name: 'Включить звук' }));

    expect(ACTIONS.onEnableSound).toHaveBeenCalledOnce();
  });

  it('handles a rejected media action without an unhandled promise', async () => {
    const onToggleCamera = vi.fn().mockRejectedValue(new Error('Denied'));
    renderRoomControls({ onToggleCamera });

    fireEvent.click(screen.getByRole('button', { name: 'Выключить камеру' }));

    await waitFor(() => {
      expect(
        screen.getByText('Не удалось выполнить действие. Повторите попытку.'),
      ).toBeVisible();
    });
  });

  it('shows an error when both clipboard methods fail', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(false),
    });
    renderRoomControls();

    fireEvent.click(screen.getByRole('button', { name: 'Поделиться' }));

    await waitFor(() => {
      expect(screen.getByText('Не удалось скопировать ссылку')).toBeVisible();
    });
  });
});
