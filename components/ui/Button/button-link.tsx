import Link from 'next/link';
import { clsx } from 'clsx';
import styles from './button.module.css';

interface ButtonLinkProps extends React.ComponentProps<typeof Link> {
  variant?: 'primary' | 'secondary';
}

/** A link that looks like a small button, for the main way on to another page */
export default function ButtonLink({
  variant = 'primary',
  className,
  ...props
}: ButtonLinkProps) {
  return (
    <Link
      className={clsx(styles.button, styles.link, styles[variant], styles.sm, className)}
      {...props}
    />
  );
}
