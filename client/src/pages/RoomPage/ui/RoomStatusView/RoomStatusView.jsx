import { StatusView } from '../../../../shared/ui/StatusView';
import { ROOM_STATUS_ACTION, ROOM_STATUS_CONFIG } from '../../constants';

/** Renders one configured room-session lifecycle state */
export const RoomStatusView = ({ status, error, onRetry, onReturnHome }) => {
    const statusConfig = ROOM_STATUS_CONFIG[status];

    if (!statusConfig) {
        return null;
    }

    const description =
        statusConfig.useSessionError && error?.message ? error.message : statusConfig.description;
    const onAction = statusConfig.action === ROOM_STATUS_ACTION.RETRY ? onRetry : onReturnHome;

    return (
        <StatusView
            actionLabel={statusConfig.actionLabel}
            description={description}
            onAction={statusConfig.action ? onAction : undefined}
            title={statusConfig.title}
        />
    );
};

