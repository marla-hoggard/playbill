'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { clsx } from 'clsx';
import Button from '@/components/ui/Button/button';
import styles from './menu.module.css';

interface MenuProps {
  /** Content of the button that opens the menu */
  trigger: React.ReactNode;
  /** Accessible name for the trigger, when its content isn't descriptive on its own */
  triggerLabel?: string;
  /** Non-interactive content above the items, ex: who is signed in */
  header?: React.ReactNode;
  /** MenuItem elements */
  children: React.ReactNode;
  /** Which edge of the trigger the menu lines up with */
  align?: 'start' | 'end';
  className?: string;
}

/**
 * A button that opens a dropdown of actions.
 * Closes on Escape, Tab, an outside click, or choosing an item. Arrow keys move between items.
 */
export default function Menu({
  trigger,
  triggerLabel,
  header,
  children,
  align = 'end',
  className,
}: MenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!isOpen) return;

    // Opening moves focus into the menu so keyboard users land on the first action
    getItems(listRef.current)[0]?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const close = ({ restoreFocus }: { restoreFocus: boolean }) => {
    setIsOpen(false);
    // Hiding the menu drops focus from its items, so hand it back to the trigger
    if (restoreFocus) triggerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      close({ restoreFocus: false });
      return;
    }

    const items = getItems(listRef.current);
    if (items.length === 0) return;
    const current = items.findIndex((item) => item === document.activeElement);
    const nextIndex: Record<string, number> = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (event.key in nextIndex) {
      event.preventDefault();
      items[nextIndex[event.key]].focus();
    }
  };

  return (
    // Handles keys on the trigger too, so Escape closes the menu wherever focus is
    <div
      ref={containerRef}
      className={clsx(styles.menu, className)}
      onKeyDown={isOpen ? handleKeyDown : undefined}
    >
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        className={styles.trigger}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen(!isOpen)}
      >
        {trigger}
      </Button>
      <div
        className={clsx(styles.popover, styles[align])}
        hidden={!isOpen}
      >
        {header && <div className={styles.header}>{header}</div>}
        <div
          ref={listRef}
          id={menuId}
          role="menu"
          aria-label={triggerLabel}
          className={styles.items}
          // Choosing any item closes the menu
          onClick={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest('[role="menuitem"]')
            ) {
              close({ restoreFocus: true });
            }
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function getItems(list: HTMLElement | null): HTMLElement[] {
  return Array.from(
    list?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ??
      [],
  );
}

type MenuItemProps = Omit<
  React.ComponentProps<typeof Button>,
  'variant' | 'size' | 'role'
>;

/** An action in a Menu */
export function MenuItem({ className, ...props }: MenuItemProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      role="menuitem"
      // Arrow keys move between items, so only the focused one is a Tab stop
      tabIndex={-1}
      className={clsx(styles.item, className)}
      {...props}
    />
  );
}
