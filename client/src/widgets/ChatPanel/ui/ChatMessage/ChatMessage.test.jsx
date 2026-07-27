import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatLocalTime } from '../../../../shared/utils';
import { ChatMessage } from './ChatMessage';

const CREATED_AT = 1_785_171_600_000;

describe('ChatMessage', () => {
  it('formats a user message before rendering its view', () => {
    render(
      <ChatMessage
        message={{
          id: 'message-1',
          kind: 'user',
          senderName: 'Анна',
          text: 'Добрый день',
          createdAt: CREATED_AT,
        }}
      />,
    );

    expect(screen.getByText('Анна')).toBeVisible();
    expect(screen.getByText('Добрый день')).toBeVisible();
    expect(
      screen.getByText(formatLocalTime({ timestamp: CREATED_AT })),
    ).toHaveAttribute('datetime', new Date(CREATED_AT).toISOString());
  });

  it('does not render a sender for a system message', () => {
    render(
      <ChatMessage
        message={{
          id: 'message-2',
          kind: 'system',
          senderName: 'Система',
          text: 'Анна присоединилась к комнате',
          createdAt: CREATED_AT,
        }}
      />,
    );

    expect(screen.queryByText('Система')).not.toBeInTheDocument();
    expect(screen.getByText('Анна присоединилась к комнате')).toBeVisible();
  });
});
