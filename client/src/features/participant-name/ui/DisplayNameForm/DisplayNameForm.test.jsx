import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DISPLAY_NAME_MAX_LENGTH, DISPLAY_NAME_MIN_LENGTH } from '../../../../shared/config';
import { DisplayNameForm } from './DisplayNameForm';

const FORM_PROPS = {
    description: 'Описание формы',
    fieldId: 'participant-name',
    placeholder: 'Например, Анна',
    submitLabel: 'Продолжить',
    title: 'Представьтесь',
};

describe('DisplayNameForm', () => {
    it('uses the product limit and submits a normalized valid name', () => {
        const handleSubmit = vi.fn();
        render(<DisplayNameForm {...FORM_PROPS} onSubmit={handleSubmit} />);
        const nameField = screen.getByLabelText('Ваше имя');

        expect(nameField).toHaveAttribute('maxlength', String(DISPLAY_NAME_MAX_LENGTH));
        expect(nameField).toHaveAttribute('minlength', String(DISPLAY_NAME_MIN_LENGTH));

        fireEvent.change(nameField, { target: { value: '  Анна  ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

        expect(handleSubmit).toHaveBeenCalledWith('Анна');
    });

    it('shows validation feedback without submitting an invalid name', () => {
        const handleSubmit = vi.fn();
        render(<DisplayNameForm {...FORM_PROPS} onSubmit={handleSubmit} />);

        fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

        expect(screen.getByText('Введите имя.')).toBeVisible();
        expect(handleSubmit).not.toHaveBeenCalled();
    });

    it('rejects a one-character display name', () => {
        const handleSubmit = vi.fn();
        render(<DisplayNameForm {...FORM_PROPS} onSubmit={handleSubmit} />);

        fireEvent.change(screen.getByLabelText('Ваше имя'), {
            target: { value: 'А' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

        expect(
            screen.getByText(
                `Имя должно содержать от ${DISPLAY_NAME_MIN_LENGTH} до ${DISPLAY_NAME_MAX_LENGTH} символов.`,
            ),
        ).toBeVisible();
        expect(handleSubmit).not.toHaveBeenCalled();
    });
});

