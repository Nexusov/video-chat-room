import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ROOM_SESSION_STATUS } from '../../../../features/room-session';
import { RoomStatusView } from './RoomStatusView';

describe('RoomStatusView', () => {
  it('maps a room-full error to its retry action', () => {
    const handleRetry = vi.fn();
    render(
      <RoomStatusView
        error={{ message: 'Комната заполнена сервером' }}
        onRetry={handleRetry}
        onReturnHome={vi.fn()}
        status={ROOM_SESSION_STATUS.ROOM_FULL}
      />,
    );

    expect(screen.getByText('Комната заполнена сервером')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить вход' }));
    expect(handleRetry).toHaveBeenCalledOnce();
  });

  it('maps the left state to the home action', () => {
    const handleReturnHome = vi.fn();
    render(
      <RoomStatusView
        error={null}
        onRetry={vi.fn()}
        onReturnHome={handleReturnHome}
        status={ROOM_SESSION_STATUS.LEFT}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'На главную' }));
    expect(handleReturnHome).toHaveBeenCalledOnce();
  });
});
