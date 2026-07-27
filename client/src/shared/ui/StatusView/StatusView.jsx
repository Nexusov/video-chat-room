import { Button } from '../Button';
import styles from './StatusView.module.scss';

/** Full-page status with an optional recovery action */
export const StatusView = ({
    title,
    description,
    actionLabel = '',
    onAction = null,
    isBusy = false,
}) => {
    const hasAction = Boolean(actionLabel && onAction);

    return (
        <main className={styles.page}>
            <section aria-live="polite" className={styles.card}>
                <div aria-hidden="true" className={styles.mark}>
                    ●
                </div>
                <h1>{title}</h1>
                <p>{description}</p>
                {hasAction ? (
                    <Button disabled={isBusy} onClick={onAction}>
                        {actionLabel}
                    </Button>
                ) : null}
            </section>
        </main>
    );
};

