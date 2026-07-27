import cn from 'classnames';
import styles from './FormField.module.scss';

/** Accessible form field with a label, hint, and validation feedback */
export const FormField = ({
    id,
    label,
    error = '',
    hint = '',
    className = '',
    multiline = false,
    ...fieldProps
}) => {
    const descriptionId = `${id}-description`;
    const FieldComponent = multiline ? 'textarea' : 'input';
    const fieldClassName = cn(styles.field, {
        [styles.invalid]: Boolean(error),
        [styles.textarea]: multiline,
    });
    const description = error || hint;

    return (
        <div className={cn(styles.wrapper, className)}>
            <label className={styles.label} htmlFor={id}>
                {label}
            </label>
            <FieldComponent
                aria-describedby={description ? descriptionId : undefined}
                aria-invalid={Boolean(error)}
                className={fieldClassName}
                id={id}
                {...fieldProps}
            />
            {description ? (
                <span
                    className={cn(styles.description, {
                        [styles.error]: Boolean(error),
                    })}
                    id={descriptionId}
                >
                    {description}
                </span>
            ) : null}
        </div>
    );
};

