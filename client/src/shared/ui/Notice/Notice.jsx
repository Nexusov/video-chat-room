import classNames from 'classnames';
import styles from './Notice.module.scss';

/** Inline notice for device, action, and connection feedback. */
export const Notice = ({ children, tone = 'warning', role = 'status' }) => (
  <div className={classNames(styles.notice, styles[tone])} role={role}>
    {children}
  </div>
);
