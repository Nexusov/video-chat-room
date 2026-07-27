import classNames from 'classnames';
import styles from './Button.module.scss';

/** Reusable application button with consistent visual variants. */
export const Button = ({
  children,
  className = '',
  variant = 'primary',
  type = 'button',
  ...buttonProps
}) => {
  const buttonClassName = classNames(
    styles.button,
    styles[variant],
    className,
  );

  return (
    <button className={buttonClassName} type={type} {...buttonProps}>
      {children}
    </button>
  );
};
