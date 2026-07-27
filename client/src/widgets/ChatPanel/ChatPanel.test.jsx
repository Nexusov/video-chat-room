import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatPanel } from './ChatPanel';

describe('ChatPanel', () => {
  it('rejects a whitespace-only message', () => {
    const sendMessage = vi.fn();

    render(<ChatPanel messages={[]} onSendMessage={sendMessage} />);
    fireEvent.change(screen.getByLabelText('Сообщение'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    expect(sendMessage).not.toHaveBeenCalled();
    expect(screen.getByText('Введите сообщение.')).toBeVisible();
  });

  it('sends trimmed plain text and clears the draft', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true });

    render(<ChatPanel messages={[]} onSendMessage={sendMessage} />);
    fireEvent.change(screen.getByLabelText('Сообщение'), {
      target: { value: '  Добрый день  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith('Добрый день');
    });
    expect(screen.getByLabelText('Сообщение')).toHaveValue('');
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
    const { rerender } = render(
      <ChatPanel messages={[]} onSendMessage={vi.fn()} />,
    );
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
