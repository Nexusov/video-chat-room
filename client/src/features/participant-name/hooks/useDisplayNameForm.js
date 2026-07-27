import { useState } from 'react';
import { validateDisplayName } from '../../../shared/utils';

/** Manages display-name validation and normalized form submission */
export const useDisplayNameForm = ({ onSubmit }) => {
    const [displayName, setDisplayName] = useState('');
    const [nameError, setNameError] = useState('');

    const handleNameChange = (event) => {
        setDisplayName(event.target.value);
        setNameError('');
    };

    const handleSubmit = (event) => {
        event.preventDefault();

        const validationResult = validateDisplayName(displayName);

        if (!validationResult.isValid) {
            setNameError(validationResult.error);

            return;
        }

        onSubmit(validationResult.value);
    };

    return {
        displayName,
        nameError,
        handleNameChange,
        handleSubmit,
    };
};

