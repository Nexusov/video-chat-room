import { memo } from 'react';
import cn from 'classnames';
import styles from './Button.module.scss';

/** Reusable application button with consistent visual variants */
const ButtonComponent = ({
  children,
  className = '',
  variant = 'primary',
  type = 'button',
  ...buttonProps
}) => {
  const buttonClassName = cn(styles.button, styles[variant], className);

  return (
    <button className={buttonClassName} type={type} {...buttonProps}>
      {children}
    </button>
  );
};

/** Memoized application button that skips renders when its props stay unchanged */
export const Button = memo(ButtonComponent);
