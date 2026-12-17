'use client';

import { Suspense, useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { Menu as MenuIcon, X as XIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import { signout } from '@/actions/auth';
import { useCurrentUser } from '@/components/auth/user-provider';
import NavLink from './nav-link';
import styles from './mobile-nav.module.css';

interface MobileNavProps {
  links: { href: string; label: string }[];
}

/** Hamburger menu shown in place of the header's inline links and account menu on narrow screens. */
export default function MobileNav({ links }: MobileNavProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        // Hiding the menu drops focus from its links, so hand it back to the toggle
        toggleRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const ToggleIcon = isOpen ? XIcon : MenuIcon;

  return (
    <div ref={containerRef} className={styles.mobileNav}>
      <Button
        ref={toggleRef}
        type="button"
        variant="ghost"
        className={styles.toggle}
        aria-label={isOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={isOpen}
        aria-controls="mobile-nav-menu"
        onClick={() => setIsOpen(!isOpen)}
      >
        <ToggleIcon className={styles.icon} aria-hidden="true" />
      </Button>
      <nav id="mobile-nav-menu" className={styles.menu} hidden={!isOpen}>
        {links.map(({ href, label }) => (
          <NavLink
            key={href}
            href={href}
            className={styles.link}
            onClick={() => setIsOpen(false)}
          >
            {label}
          </NavLink>
        ))}
        <Suspense fallback={null}>
          <MobileAccount onNavigate={() => setIsOpen(false)} />
        </Suspense>
      </nav>
    </div>
  );
}

/** The account section at the bottom of the menu: who is signed in and sign out, or sign in */
function MobileAccount({ onNavigate }: { onNavigate: () => void }) {
  const user = useCurrentUser();
  const [isSigningOut, startSignOut] = useTransition();

  if (!user) {
    return (
      <div className={styles.account}>
        <Link href="/signin" className={styles.link} onClick={onNavigate}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.account}>
      <div className={styles.identity}>
        <span className={styles.name}>{user.name}</span>
        <span className={styles.username}>@{user.displayUsername}</span>
      </div>
      <Button
        type="button"
        variant="ghost"
        className={styles.link}
        disabled={isSigningOut}
        onClick={() =>
          startSignOut(async () => {
            await signout();
            onNavigate();
          })
        }
      >
        Sign out
      </Button>
    </div>
  );
}
