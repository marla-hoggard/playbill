import { useState } from 'react';

export interface ProgressStep {
  /** Such as "Finding headshots…" */
  text: string;
  /** Takes the place of `text` once the step has run for a while, to say it isn't stuck */
  slowText?: string;
}

/** The steps of something slow, for `ProgressSteps` to show. The last one is under way. */
export function useProgressSteps() {
  const [steps, setSteps] = useState<ProgressStep[]>([]);
  return {
    steps,
    /** Clears any earlier steps and starts the first */
    start: (step: ProgressStep) => setSteps([step]),
    /** Finishes the current step and starts another below it */
    next: (step: ProgressStep) => setSteps((current) => [...current, step]),
    /** Rewrites the current step in place, for one that counts up as it goes */
    update: (step: ProgressStep) => setSteps((current) => [...current.slice(0, -1), step]),
  };
}
