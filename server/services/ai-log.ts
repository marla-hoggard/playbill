import { generateId } from '@/server/db/id';

/** Where the AI service's logs go: `console`, or something quieter for scripts and tests */
export type AiLogger = Pick<Console, 'info' | 'warn' | 'error'>;

/**
 * Labels every line about one request for an AI task with the task and a short random id, so the
 * lines of requests running at the same time can be told apart: "[ai headshots k3f9] Started".
 *
 * Log only counts, sizes, timings and errors, never the photo, the prompt, or any names.
 */
export function createAiLog(task: string, logger: AiLogger) {
  const label = `[ai ${task} ${generateId(4)}]`;
  return {
    info: (message: string) => logger.info(`${label} ${message}`),
    warn: (message: string, ...details: unknown[]) =>
      logger.warn(`${label} ${message}`, ...details),
    error: (message: string, ...details: unknown[]) =>
      logger.error(`${label} ${message}`, ...details),
  };
}

export type AiLog = ReturnType<typeof createAiLog>;

/** "7.4s" since a time from `Date.now()` */
export function formatSecondsSince(started: number): string {
  return `${((Date.now() - started) / 1000).toFixed(1)}s`;
}

/** "1 headshot", "22 headshots" */
export function formatCount(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
