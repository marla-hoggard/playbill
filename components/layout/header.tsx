import { Suspense } from 'react';
import Link from 'next/link';
import { Drama as DramaIcon } from 'lucide-react';
import MobileNav from './mobile-nav';
import NavLink from './nav-link';
import UserMenu, { UserMenuFallback } from './user-menu/user-menu';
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
      <div className={styles.account}>
        {/* Reads the session, so it streams in without holding up the rest of the page */}
        <Suspense fallback={<UserMenuFallback />}>
          <UserMenu />
        </Suspense>
      </div>
      <MobileNav links={navLinks} />
    </header>
  );
}
