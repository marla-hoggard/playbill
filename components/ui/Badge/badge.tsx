import { clsx } from 'clsx';
import styles from './badge.module.css';

type BadgeVariant = 'neutral' | 'success' | 'warning';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export default function Badge({
  className,
  variant = 'neutral',
  ...props
}: BadgeProps) {
  return (
    <span className={clsx(styles.badge, styles[variant], className)} {...props} />
  );
}
