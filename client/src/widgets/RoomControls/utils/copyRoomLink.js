/** Copies text through a temporary selection and always removes its element */
const copyTextWithSelection = ({ text, documentReference }) => {
    let textArea = null;

    try {
        textArea = documentReference.createElement('textarea');
        textArea.value = text;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        documentReference.body.append(textArea);
        textArea.select();

        return documentReference.execCommand('copy');
    } catch {
        return false;
    } finally {
        textArea?.remove();
    }
};

/** Copies a room URL using Clipboard API with a selection fallback */
export const copyRoomLink = async ({
    text,
    clipboard = navigator.clipboard,
    documentReference = document,
}) => {
    if (clipboard?.writeText) {
        try {
            await clipboard.writeText(text);

            return true;
        } catch {
            return copyTextWithSelection({ text, documentReference });
        }
    }

    return copyTextWithSelection({ text, documentReference });
};

