/** Appends one message while preventing duplicate server events */
export const appendMessage = ({ messages, message }) => {
    if (!message) {
        return messages;
    }

    const alreadyContainsMessage = messages.some(({ id }) => id === message.id);

    if (alreadyContainsMessage) {
        return messages;
    }

    return [...messages, message];
};

