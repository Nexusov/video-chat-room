import { createContext, useContext, useMemo, useState } from 'react';

const PendingParticipantContext = createContext(null);

/** Keeps a name only for the current in-memory navigation lifecycle */
export const PendingParticipantProvider = ({ children }) => {
    const [pendingParticipant, setPendingParticipant] = useState(null);
    const contextValue = useMemo(
        () => ({ pendingParticipant, setPendingParticipant }),
        [pendingParticipant],
    );

    return (
        <PendingParticipantContext.Provider value={contextValue}>
            {children}
        </PendingParticipantContext.Provider>
    );
};

/** Returns the temporary participant used while navigating into a room */
export const usePendingParticipant = () => {
    const contextValue = useContext(PendingParticipantContext);

    if (!contextValue) {
        throw new Error('usePendingParticipant must be used inside PendingParticipantProvider');
    }

    return contextValue;
};

