import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StatusView } from './StatusView';

describe('StatusView', () => {
  it('renders an explicit error and recovery action', () => {
    const handleAction = vi.fn();

    render(
      <StatusView
        actionLabel="Повторить вход"
        description="В комнате уже находятся четыре участника."
        onAction={handleAction}
        title="Комната заполнена"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Повторить вход' }));

    expect(
      screen.getByRole('heading', { name: 'Комната заполнена' }),
    ).toBeVisible();
    expect(handleAction).toHaveBeenCalledOnce();
  });
});
