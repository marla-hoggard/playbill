import Link from 'next/link';
import styles from './not-found-view.module.css';

interface NotFoundViewProps {
  title: string;
  /** Where to send people instead */
  backHref: string;
  backLabel: string;
}

export function NotFoundView({
  title,
  backHref,
  backLabel,
}: NotFoundViewProps) {
  return (
    <section className={styles.notFound}>
      <h1 className={styles.title}>{title}</h1>
      <Link href={backHref} className={styles.link}>
        {backLabel}
      </Link>
    </section>
  );
}
