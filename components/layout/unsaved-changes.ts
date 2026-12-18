'use client';

import { useEffect } from 'react';

// One flag for the whole app, so links outside the page, like the nav, can check it.
// Only one page is shown at a time, so there's never more than one page setting it.
let hasUnsavedChanges = false;

/** Marks the page as having unsaved changes while `unsaved` is true, so links ask before leaving */
export function useWarnBeforeLeaving(unsaved: boolean) {
  useEffect(() => {
    hasUnsavedChanges = unsaved;
    return () => {
      hasUnsavedChanges = false;
    };
  }, [unsaved]);
}

/**
 * For a link's `onNavigate`: asks before leaving changes unsaved, cancelling if the user says no.
 * Only covers links in the app, not closing the tab or the browser's back button.
 */
export function confirmLeaving(event: { preventDefault: () => void }) {
  if (hasUnsavedChanges && !window.confirm('You have unsaved changes. Leave without saving?')) {
    event.preventDefault();
  }
}
