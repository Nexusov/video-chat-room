import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CHAT_MESSAGE_MAX_LENGTH } from '../../shared/config';
import { ChatPanel } from './ChatPanel';
import { CHAT_TEXT } from './constants';

describe('ChatPanel', () => {
    it('uses the configured message-length limit', () => {
        render(<ChatPanel messages={[]} onSendMessage={vi.fn()} />);

        expect(screen.getByLabelText(CHAT_TEXT.FIELD_LABEL)).toHaveAttribute(
            'maxlength',
            String(CHAT_MESSAGE_MAX_LENGTH),
        );
    });

    it('rejects a whitespace-only message', () => {
        const sendMessage = vi.fn();

        render(<ChatPanel messages={[]} onSendMessage={sendMessage} />);
        fireEvent.change(screen.getByLabelText(CHAT_TEXT.FIELD_LABEL), {
            target: { value: '   ' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

        expect(sendMessage).not.toHaveBeenCalled();
        expect(screen.getByText('Введите сообщение.')).toBeVisible();
    });

    it('sends trimmed plain text and clears the draft', async () => {
        const sendMessage = vi.fn().mockResolvedValue({ ok: true });

        render(<ChatPanel messages={[]} onSendMessage={sendMessage} />);
        fireEvent.change(screen.getByLabelText(CHAT_TEXT.FIELD_LABEL), {
            target: { value: '  Добрый день  ' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith('Добрый день');
        });
        expect(screen.getByLabelText(CHAT_TEXT.FIELD_LABEL)).toHaveValue('');
    });

    it('renders unsafe markup as text', () => {
        const unsafeText = '<img src=x onerror=alert(1)>';
        const messages = [
            {
                id: 'message-1',
                kind: 'user',
                senderName: '<script>',
                text: unsafeText,
                createdAt: 1785171600000,
            },
        ];

        render(<ChatPanel messages={messages} onSendMessage={vi.fn()} />);

        expect(screen.getByText(unsafeText)).toBeVisible();
        expect(document.querySelector('img')).not.toBeInTheDocument();
        expect(document.querySelector('script')).not.toBeInTheDocument();
    });

    it('scrolls to the latest message', () => {
        const { rerender } = render(<ChatPanel messages={[]} onSendMessage={vi.fn()} />);
        const messages = [
            {
                id: 'latest-message',
                kind: 'system',
                text: 'Анна присоединилась к комнате',
                createdAt: 1785171600000,
            },
        ];

        rerender(<ChatPanel messages={messages} onSendMessage={vi.fn()} />);

        expect(Element.prototype.scrollTo).toHaveBeenLastCalledWith({
            top: expect.any(Number),
            behavior: 'smooth',
        });
    });
});

