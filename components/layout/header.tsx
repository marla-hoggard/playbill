import Link from 'next/link';
import { Drama as DramaIcon } from 'lucide-react';
import styles from './header.module.css';

export default function Header() {
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.title}>
        <DramaIcon className={styles.icon} />
        Playbill
      </Link>
      <Link href="/performances/new" className={styles.addLink}>
        Add Show
      </Link>
    </header>
  );
}
