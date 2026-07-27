/** Formats a server epoch timestamp as local hours and minutes */
export const formatLocalTime = ({ timestamp, locale } = {}) => {
    const date = new Date(timestamp);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    return new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(date);
};

