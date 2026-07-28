import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PendingParticipantProvider } from '../../app/model/PendingParticipantContext';

const { mockUseRoomSession, sessionStatus } = vi.hoisted(() => ({
  mockUseRoomSession: vi.fn(),
  sessionStatus: {
    IDLE: 'idle',
    JOINING: 'joining',
    ACTIVE: 'active',
    ROOM_FULL: 'room-full',
    UNSUPPORTED: 'unsupported',
    SERVER_UNAVAILABLE: 'server-unavailable',
    CONNECTION_LOST: 'connection-lost',
    LEAVING: 'leaving',
    LEFT: 'left',
  },
}));

vi.mock('../../features/room-session', () => ({
  useRoomSession: mockUseRoomSession,
  ROOM_SESSION_STATUS: sessionStatus,
}));

import { RoomPage } from './RoomPage';
import styles from './RoomPage.module.scss';

/** Builds a complete mocked session value for a selected UI status */
const createSessionValue = ({ status, error = null, ...overrides }) => ({
  status,
  error,
  selfParticipantId: null,
  participants: [],
  messages: [],
  mediaState: { audioEnabled: false, videoEnabled: false },
  mediaWarnings: [],
  peerErrors: {},
  localStream: null,
  getRemoteStream: vi.fn(),
  join: vi.fn(),
  retry: vi.fn().mockResolvedValue({ ok: true }),
  leave: vi.fn().mockResolvedValue({ ok: true }),
  toggleMicrophone: vi.fn().mockResolvedValue({ ok: true }),
  toggleCamera: vi.fn().mockResolvedValue({ ok: true }),
  sendMessage: vi.fn().mockResolvedValue({ ok: true }),
  ...overrides,
});

/** Renders a direct room URL and submits a participant name */
const renderRoomPage = ({ status, error = null, ...overrides }) => {
  const sessionValue = createSessionValue({ status, error, ...overrides });
  mockUseRoomSession.mockReturnValue(sessionValue);
  const renderResult = render(
    <MemoryRouter initialEntries={['/room/test-room']}>
      <PendingParticipantProvider>
        <Routes>
          <Route element={<RoomPage />} path="/room/:roomId" />
        </Routes>
      </PendingParticipantProvider>
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('Ваше имя'), {
    target: { value: 'Анна' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }));

  return { sessionValue, ...renderResult };
};

describe('RoomPage states', () => {
  beforeEach(() => {
    mockUseRoomSession.mockReset();
  });

  it('renders the full-room state with retry', () => {
    renderRoomPage({
      status: sessionStatus.ROOM_FULL,
      error: { message: 'Комната заполнена' },
    });

    expect(
      screen.getByRole('heading', { name: 'Комната заполнена' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Повторить вход' }),
    ).toBeVisible();
  });

  it('renders the unsupported WebRTC state', () => {
    renderRoomPage({ status: sessionStatus.UNSUPPORTED });

    expect(
      screen.getByRole('heading', { name: 'WebRTC не поддерживается' }),
    ).toBeVisible();
  });

  it('renders a lost connection without automatic reconnection', () => {
    renderRoomPage({ status: sessionStatus.CONNECTION_LOST });

    expect(
      screen.getByRole('heading', { name: 'Соединение прервано' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Войти снова' })).toBeVisible();
  });

  it('renders joining and server-unavailable states explicitly', () => {
    const { unmount } = renderRoomPage({ status: sessionStatus.JOINING });
    expect(screen.getByRole('heading', { name: 'Подключение…' })).toBeVisible();
    unmount();

    renderRoomPage({
      status: sessionStatus.SERVER_UNAVAILABLE,
      error: { message: 'Сигнальный сервер недоступен' },
    });
    expect(
      screen.getByRole('heading', {
        name: 'Не удалось подключиться к серверу',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Повторить подключение' }),
    ).toBeVisible();
  });

  it.each([
    [sessionStatus.LEAVING, 'Выходим из комнаты…'],
    [sessionStatus.LEFT, 'Вы вышли из комнаты'],
  ])('renders the %s lifecycle state', (status, heading) => {
    renderRoomPage({ status });

    expect(screen.getByRole('heading', { name: heading })).toBeVisible();
  });

  it('renders an active room with a media-device warning', () => {
    const { container } = renderRoomPage({
      status: sessionStatus.ACTIVE,
      mediaWarnings: [
        { code: 'VIDEO_UNAVAILABLE', message: 'Камера недоступна' },
      ],
    });

    expect(screen.getByText('Камера недоступна')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Встреча' })).toBeVisible();
    expect(container.querySelector(`.${styles.callArea}`)).not.toHaveClass(
      styles.callAreaWithoutNotices,
    );
  });

  it('keeps video and controls in explicit grid areas without notices', () => {
    const { container } = renderRoomPage({ status: sessionStatus.ACTIVE });
    const callArea = container.querySelector(`.${styles.callArea}`);

    expect(callArea).toHaveClass(styles.callAreaWithoutNotices);
    expect(
      container.querySelector(`.${styles.videoGrid}`),
    ).toBeInTheDocument();
    expect(
      container.querySelector(`.${styles.roomControls}`),
    ).toBeInTheDocument();
  });

  it('recovers remote autoplay after the explicit sound gesture', async () => {
    const autoplayError = new Error('Autoplay blocked');
    autoplayError.name = 'NotAllowedError';
    HTMLMediaElement.prototype.play
      .mockRejectedValueOnce(autoplayError)
      .mockResolvedValueOnce();
    renderRoomPage({
      status: sessionStatus.ACTIVE,
      selfParticipantId: 'self',
      participants: [
        {
          id: 'remote',
          displayName: 'Борис',
          audioEnabled: true,
          videoEnabled: false,
        },
      ],
      getRemoteStream: vi.fn(() => ({ id: 'remote-audio-stream' })),
    });
    const enableSoundButton = await screen.findByRole('button', {
      name: 'Включить звук',
    });

    fireEvent.click(enableSoundButton);

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Включить звук' }),
      ).not.toBeInTheDocument();
    });
  });
});
