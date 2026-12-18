'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { confirmLeaving } from './unsaved-changes';

type NavLinkProps = Omit<React.ComponentProps<typeof Link>, 'href'> & {
  href: string;
};

/**
 * A link that sets `aria-current` while on its route or any route nested under it.
 * Style the active state with `&[aria-current]`.
 * Asks before leaving a page with unsaved changes.
 */
export default function NavLink(props: NavLinkProps) {
  return (
    // usePathname suspends while prerendering routes with dynamic params, and without a boundary
    // the production build fails. The fallback is the same link, just not marked as current.
    <Suspense fallback={<Link onNavigate={confirmLeaving} {...props} />}>
      <ActiveNavLink {...props} />
    </Suspense>
  );
}

function ActiveNavLink({ href, ...props }: NavLinkProps) {
  const pathname = usePathname();
  const isExact = pathname === href;
  // The trailing slash keeps a route from matching others that merely start with the same text
  const isNested = pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      aria-current={isExact ? 'page' : isNested ? 'true' : undefined}
      onNavigate={confirmLeaving}
      {...props}
    />
  );
}
