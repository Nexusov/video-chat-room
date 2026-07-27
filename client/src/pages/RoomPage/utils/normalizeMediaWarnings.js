/** Normalizes media warnings into stable renderable items */
export const normalizeMediaWarnings = (warnings) =>
    warnings.map((warning, warningIndex) => ({
        key:
            typeof warning === 'string'
                ? `${warning}-${warningIndex}`
                : `${warning.code}-${warningIndex}`,
        message: typeof warning === 'string' ? warning : warning.message,
    }));

