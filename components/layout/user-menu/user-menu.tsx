'use client';

import { useTransition } from 'react';
import Link from 'next/link';
import { CircleUser as CircleUserIcon } from 'lucide-react';
import { signout } from '@/actions/auth';
import { useCurrentUser } from '@/components/auth/user-provider';
import Menu, { MenuItem } from '@/components/ui/Menu/menu';
import styles from './user-menu.module.css';

/** The header's account control: a sign in link, or the signed-in user's menu */
export default function UserMenu() {
  const user = useCurrentUser();
  const [isSigningOut, startSignOut] = useTransition();

  if (!user) {
    return (
      <Link href="/signin" className={styles.signInLink}>
        Sign in
      </Link>
    );
  }

  return (
    <Menu
      triggerLabel={`Account menu for ${user.firstName}`}
      trigger={
        <span className={styles.trigger}>
          <CircleUserIcon className={styles.icon} aria-hidden="true" />
          <span className={styles.firstName}>{user.firstName}</span>
        </span>
      }
      header={
        <div className={styles.identity}>
          <span className={styles.name}>{user.name}</span>
          <span className={styles.username}>@{user.displayUsername}</span>
        </div>
      }
    >
      <MenuItem
        disabled={isSigningOut}
        onClick={() => startSignOut(() => signout())}
      >
        Sign out
      </MenuItem>
    </Menu>
  );
}

/** Holds the menu's space while the session loads, so the header doesn't shift */
export function UserMenuFallback() {
  return <span className={styles.fallback} aria-hidden="true" />;
}
