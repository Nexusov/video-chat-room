import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PendingParticipantProvider } from '../../app/model/PendingParticipantContext';
import { HomePage } from './HomePage';

/** Renders the home page with its required application providers. */
const renderHomePage = () =>
  render(
    <MemoryRouter>
      <PendingParticipantProvider>
        <HomePage />
      </PendingParticipantProvider>
    </MemoryRouter>,
  );

describe('HomePage', () => {
  it('rejects an empty participant name', () => {
    renderHomePage();

    fireEvent.click(screen.getByRole('button', { name: 'Создать комнату' }));

    expect(screen.getByText('Введите имя.')).toBeInTheDocument();
  });

  it('rejects special characters in a participant name', () => {
    renderHomePage();

    fireEvent.change(screen.getByLabelText('Ваше имя'), {
      target: { value: '<Алекс>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Создать комнату' }));

    expect(
      screen.getByText(
        'Используйте только буквы, цифры, одиночные пробелы и дефисы.',
      ),
    ).toBeInTheDocument();
  });
});
