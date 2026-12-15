import Link from 'next/link';
import { Drama as DramaIcon } from 'lucide-react';
import MobileNav from './mobile-nav';
import NavLink from './nav-link';
import styles from './header.module.css';

const navLinks = [
  { href: '/performers', label: 'Performers' },
  { href: '/performances', label: 'Performances' },
];

export default function Header() {
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.title}>
        <DramaIcon className={styles.icon} />
        Playbill
      </Link>
      <nav className={styles.nav}>
        {navLinks.map(({ href, label }) => (
          <NavLink key={href} href={href} className={styles.navLink}>
            {label}
          </NavLink>
        ))}
      </nav>
      <MobileNav links={navLinks} />
    </header>
  );
}
