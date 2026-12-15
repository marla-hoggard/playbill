import { clsx } from 'clsx';
import { ChevronRight as ChevronRightIcon } from 'lucide-react';
import styles from './disclosure.module.css';

interface DisclosureProps extends React.DetailsHTMLAttributes<HTMLDetailsElement> {
  label: React.ReactNode;
}

/** Collapsible content built on native <details>, so it needs no client JS. */
export default function Disclosure({
  label,
  className,
  children,
  ...props
}: DisclosureProps) {
  return (
    <details className={clsx(styles.disclosure, className)} {...props}>
      <summary className={styles.summary}>
        <ChevronRightIcon
          className={styles.chevron}
          size={14}
          aria-hidden="true"
        />
        {label}
      </summary>
      <div className={styles.content}>{children}</div>
    </details>
  );
}
