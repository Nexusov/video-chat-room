import cn from 'classnames';
import { DISPLAY_NAME_MAX_LENGTH, DISPLAY_NAME_MIN_LENGTH } from '../../../../shared/config';
import { Button } from '../../../../shared/ui/Button';
import { FormField } from '../../../../shared/ui/FormField';
import { useDisplayNameForm } from '../../hooks/useDisplayNameForm';
import styles from './DisplayNameForm.module.scss';

const DISPLAY_NAME_LABEL = 'Ваше имя';

/** Reusable validated form for choosing a participant display name */
export const DisplayNameForm = ({
    className = '',
    description,
    eyebrow = '',
    fieldId,
    footer = '',
    onSubmit,
    placeholder,
    submitLabel,
    title,
    titleAs = 'h1',
}) => {
    const { displayName, nameError, handleNameChange, handleSubmit } = useDisplayNameForm({
        onSubmit,
    });
    const TitleComponent = titleAs;

    return (
        <form className={cn(styles.form, className)} noValidate onSubmit={handleSubmit}>
            <div className={styles.heading}>
                {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
                <TitleComponent className={styles.title}>{title}</TitleComponent>
                <p className={styles.description}>{description}</p>
            </div>
            <FormField
                autoComplete="off"
                autoFocus
                error={nameError}
                id={fieldId}
                label={DISPLAY_NAME_LABEL}
                maxLength={DISPLAY_NAME_MAX_LENGTH}
                minLength={DISPLAY_NAME_MIN_LENGTH}
                onChange={handleNameChange}
                placeholder={placeholder}
                value={displayName}
            />
            <Button type="submit">{submitLabel}</Button>
            {footer ? <p className={styles.footer}>{footer}</p> : null}
        </form>
    );
};

