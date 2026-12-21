'use client';

import { useEffect, useState } from 'react';
import { Check as CheckIcon, Loader2 as LoaderIcon } from 'lucide-react';
import type { ProgressStep } from './use-progress-steps';
import styles from './progress-steps.module.css';

/** How long a step runs before its `slowText` is shown */
const SLOW_AFTER_MS = 15_000;

/**
 * The steps of something slow, one line each: the finished ones ticked, and the last under way.
 * Put it in a `role="status"` element that's always on the page, with `aria-atomic={false}` so
 * screen readers announce only the new line. Get `steps` from `useProgressSteps`.
 */
export default function ProgressSteps({ steps }: { steps: ProgressStep[] }) {
  return (
    <ul className={styles.steps}>
      {steps.map((step, i) => {
        const isCurrent = i === steps.length - 1;
        return (
          <li key={i} className={styles.step}>
            {isCurrent ? (
              <LoaderIcon size={16} className={styles.spinner} aria-hidden />
            ) : (
              <CheckIcon size={16} className={styles.done} aria-hidden />
            )}
            <span>{isCurrent ? <CurrentText step={step} /> : step.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function CurrentText({ step: { text, slowText } }: { step: ProgressStep }) {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (isSlow && slowText) || text;
}
