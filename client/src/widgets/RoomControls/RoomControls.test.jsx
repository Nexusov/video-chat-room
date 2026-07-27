import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomControls } from './RoomControls';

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

    it('shows actual disabled media states', () => {
        renderRoomControls({
            mediaState: { audioEnabled: false, videoEnabled: false },
        });

        expect(screen.getByRole('button', { name: 'Включить микрофон' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );
        expect(screen.getByRole('button', { name: 'Включить камеру' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );
    });

    it('confirms copying the current room URL', async () => {
        const writeText = vi.fn().mockResolvedValue();
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        renderRoomControls();

        fireEvent.click(screen.getByRole('button', { name: 'Скопировать ссылку' }));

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

        fireEvent.click(screen.getByRole('button', { name: 'Скопировать ссылку' }));

        await waitFor(() => {
            expect(screen.getByText('Не удалось скопировать ссылку')).toBeVisible();
        });
    });
});

