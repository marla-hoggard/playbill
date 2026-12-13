import Link from 'next/link';
import { Users as UsersIcon, Theater as TheaterIcon } from 'lucide-react';
import styles from './page.module.css';

export default function Home() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Playbill</h1>
      <div className={styles.cards}>
        <Link href="/performers" className={styles.card}>
          <UsersIcon className={styles.cardIcon} />
          <span className={styles.cardTitle}>Performers</span>
        </Link>
        <Link href="/performances" className={styles.card}>
          <TheaterIcon className={styles.cardIcon} />
          <span className={styles.cardTitle}>Performances</span>
        </Link>
      </div>
    </main>
  );
}
