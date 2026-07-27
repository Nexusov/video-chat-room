import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PendingParticipantProvider } from '../../app/model/PendingParticipantContext';
import { HomePage } from './HomePage';

/** Exposes the current in-memory path for navigation assertions */
const LocationProbe = () => {
    const { pathname } = useLocation();

    return <output data-testid="current-location">{pathname}</output>;
};

/** Renders the home page with its required application providers */
const renderHomePage = () =>
    render(
        <MemoryRouter>
            <PendingParticipantProvider>
                <HomePage />
                <LocationProbe />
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
            screen.getByText('Используйте только буквы, цифры, одиночные пробелы и дефисы.'),
        ).toBeInTheDocument();
    });

    it('creates a room and navigates after a successful submit', () => {
        renderHomePage();

        fireEvent.change(screen.getByLabelText('Ваше имя'), {
            target: { value: 'Анна' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Создать комнату' }));

        expect(screen.getByTestId('current-location').textContent).toMatch(
            /^\/room\/[A-Za-z0-9_-]+$/,
        );
    });
});

