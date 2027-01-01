import { setTimeout as sleep } from 'timers/promises';
import {
  ApiError,
  type GenerateContentParameters,
  GoogleGenAI,
  PartMediaResolutionLevel,
  ThinkingLevel,
} from '@google/genai';
import { z } from 'zod';
import { createStraightShape, isShapeValid } from '@/lib/crop-image';
import { tidyName } from '@/lib/match-names';
import { AppError } from '@/server/errors';
import { createCachingAiClient } from '@/server/services/ai-cache';
import {
  type AiLog,
  type AiLogger,
  createAiLog,
  formatCount,
  formatSecondsSince,
} from '@/server/services/ai-log';
import type {
  AiImageType,
  FindBiosResult,
  FindCastListResult,
  FindHeadshotsResult,
  FoundHeadshot,
} from '@/types/ai';
import type { Point } from '@/types/image';

/**
 * The models for each AI task, tried in order until one answers. Each has its own free allowance,
 * so the next is tried whether one is overloaded, which happens often on the free tier; at its
 * usage limit; or gave a reply that can't be read. Overloaded ones are  tried again after a wait (`RETRY_DELAYS_MS`).
 * Tasks start with different models where they can, to spread out their use. A task's `GEMINI_<TASK>_MODEL`
 * environment variable, or a model chosen in the call, replaces its list.
 * Compare models on real photos with `pnpm ai:eval` before changing one.
 */
const TASK_MODELS = {
  /**
   * The corners are rough on their own, but the browser snaps them to each picture's printed edge
   * (`lib/snap-corners.ts`), which makes them as accurate as the precise model's, on a free
   * allowance of hundreds of requests a day rather than a few. See `pnpm ai:eval --snap`.
   */
  headshots: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  /** Both read real cast lists almost perfectly. See `pnpm ai:eval:cast`. */
  castList: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
  /**
   * Strongly prefers 3.1, since 3.5 got far fewer bios exactly right and lost
   * more italics, at twice the time. So 3.5 is only a last resort (`FIRST_MODEL_PREFERRED`),
   * and the user is told when it answered. See `pnpm ai:eval:bios`.
   */
  bios: ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
} as const satisfies Record<string, readonly string[]>;

export type AiTask = keyof typeof TASK_MODELS;

/**
 * Tasks whose first model reads far better than the others, so it's tried again while it's only
 * overloaded, and the others are a last resort: tried in the last round, or as soon as the first
 * is at its usage limit or fails in some other way. See `generateForTask`.
 */
const FIRST_MODEL_PREFERRED: ReadonlySet<AiTask> = new Set(['bios']);

/**
 * For a task that prefers its first model, the time each try of that model leaves for the others,
 * so a slow first model can't use up the whole request. The backup read bio pages in 14-19s.
 */
const BACKUP_RESERVE_MS = 30_000;

/** Whether `model` is one of a task's backup models rather than its first, or one chosen for it */
function isBackupModel(
  task: AiTask,
  model: string,
  chosen: string | undefined,
): boolean {
  return !chosen && model !== TASK_MODELS[task][0];
}

export const HEADSHOTS_MODEL = TASK_MODELS.headshots[0];
export const HEADSHOTS_FALLBACK_MODEL = TASK_MODELS.headshots[1];
export const CAST_LIST_MODEL = TASK_MODELS.castList[0];
export const CAST_LIST_FALLBACK_MODEL = TASK_MODELS.castList[1];
export const BIOS_MODEL = TASK_MODELS.bios[0];
export const BIOS_FALLBACK_MODEL = TASK_MODELS.bios[1];

/**
 * Places corners well even where there's no printed edge to snap to, but the free tier allows only
 * 20 requests a day. Offered to the user to try again with, never used on its own.
 */
export const PRECISE_HEADSHOTS_MODEL = 'gemini-4-helium';

/** Reading a page can take a while, especially with thinking models */
export const REQUEST_TIMEOUT_MS = 100_000;

/**
 * For each try from a task's list of fast models, which answer in well under 15 seconds. An
 * overloaded model can hang rather than refuse, and every try has to fit within a route's maxDuration.
 */
const FAST_REQUEST_TIMEOUT_MS = 45_000;

/** The waits before trying a task's overloaded models again, which often answer moments later */
const RETRY_DELAYS_MS = [2_000, 5_000];

/** For every try of a task together, to answer before the route's maxDuration */
const TASK_TIME_LIMIT_MS = 100_000;

/** The least time worth starting a try with */
const MIN_TRY_MS = 15_000;

export interface AiImage {
  data: Uint8Array;
  mimeType: AiImageType;
}

/** Tokens one request used, as Gemini bills them. Thinking is billed as output. */
export interface AiUsage {
  input: number;
  /** The answer and the thinking together */
  output: number;
  thinking: number;
}

export interface AiResponse {
  text: string | undefined;
  usage?: AiUsage;
  /**
   * Gemini's name for why it stopped, or why it blocked the request: "STOP" when it finished,
   * "MAX_TOKENS", "RECITATION" and so on
   */
  stopReason?: string;
  /** Reused from an earlier request, without asking Gemini */
  cached?: boolean;
  /** Keeps a new answer to reuse, from a client that can. Call it only once the answer is read. */
  save?: () => Promise<void>;
}

/** The one Gemini call the service makes, so a test or script can supply its own */
export interface AiClient {
  generateContent(params: GenerateContentParameters): Promise<AiResponse>;
}

/** Asks one model, with a timeout instead of the client's own if there is one */
type ModelRequest = (
  model: string,
  timeoutMs: number | undefined,
) => Promise<AiResponse>;

interface AiConfig {
  apiKey?: string;
  /** A model for a task, tried instead of its usual list */
  models?: Partial<Record<AiTask, string>>;
  /** Used instead of a Gemini client made from `apiKey` */
  client?: AiClient;
  /** Instead of the usual waits before trying again, so tests don't have to wait */
  retryDelaysMs?: number[];
  /** Instead of `console` */
  logger?: AiLogger;
}

/**
 * - `overloaded`: the servers are busy, didn't answer in time, or couldn't be reached
 * - `minuteLimit`: too many requests or tokens in a minute, which may mean the app is sending more
 *   than it should
 * - `dayLimit`: too many requests in a day
 * - `failed`: anything else, such as a missing API key, which trying again won't fix
 */
type AiUnavailableReason = 'overloaded' | 'minuteLimit' | 'dayLimit' | 'failed';

const UNAVAILABLE_MESSAGES: Record<AiUnavailableReason, string> = {
  overloaded:
    'The AI is overloaded right now. Please try again in a few minutes.',
  minuteLimit:
    'Too many AI requests in the last minute. Please wait a minute and try again.',
  dayLimit: 'The AI’s daily limit has been reached. Please try again tomorrow.',
  failed: 'Something went wrong with the AI. Please try again.',
};

/** The AI didn't answer, for the given `reason`. Its message is written to show to the user. */
export class AiUnavailableError extends AppError {
  readonly reason: AiUnavailableReason;

  constructor(
    reason: AiUnavailableReason,
    message = UNAVAILABLE_MESSAGES[reason],
    /** The original error, for the logs */
    cause?: unknown,
  ) {
    super({ message, statusCode: 503 });
    this.name = 'AiUnavailableError';
    this.reason = reason;
    this.cause = cause;
  }
}

/**
 * What to tell the user when Gemini cut its own answer off, by its name for why. RECITATION is its
 * filter for text too close to something published, which printed bios often are.
 */
const BLOCKED_MESSAGES: Record<string, string> = {
  RECITATION:
    'Gemini blocked the response because the text is too close to something already published (“recitation”). Trying again usually won’t help.',
  MAX_TOKENS:
    'The AI ran out of room before finishing its answer. Try again with fewer pages at a time.',
  ...Object.fromEntries(
    ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].map((reason) => [
      reason,
      `Gemini blocked the response because of ${reason}. Trying again usually won’t help.`,
    ]),
  ),
};

/** The AI replied, but not in the shape that was asked for */
export class AiResponseError extends AppError {
  /** What was wrong with the reply, for the logs, so without any of its text */
  readonly problem: string;
  /** Gemini's name for why it cut its answer off, if that's what was wrong: "RECITATION" */
  readonly blockedBy?: string;

  constructor(problem: string, stopReason?: string) {
    const blockedMessage = stopReason && BLOCKED_MESSAGES[stopReason];
    super({
      message:
        blockedMessage ||
        'The AI returned something unexpected. Please try again.',
      statusCode: 502,
    });
    this.name = 'AiResponseError';
    this.problem = problem;
    if (blockedMessage) this.blockedBy = stopReason;
  }
}

/** Gemini gives positions as [y, x] on a 0-1000 grid, whatever the image's size or shape */
const GRID_SCALE = 1000;

const CORNERS_SCHEMA = {
  type: 'array',
  minItems: 4,
  maxItems: 4,
  items: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: { type: 'integer' },
  },
};

const HEADSHOTS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    headshots: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, corners: CORNERS_SCHEMA },
        required: ['name', 'corners'],
      },
    },
  },
  required: ['headshots'],
};

const ZHeadshotsResponse = z.object({
  headshots: z.array(
    z.object({
      name: z.string(),
      corners: z.array(z.tuple([z.number(), z.number()])).length(4),
    }),
  ),
});

/**
 * Asks for the four corners of each picture rather than an upright box, because a photo of a page
 * is rarely straight on: scored against hand-placed corners, boxes were never close enough to use
 * without adjusting, while about half of the corners were. See `pnpm ai:eval`.
 */
function getHeadshotsPrompt(
  knownNames: string[],
  { borderHint = false } = {},
): string {
  const lines = [
    'This is a photo of a page from a theater playbill with headshots of the cast.',
    'Each headshot is a printed picture with the performer’s name under or beside it.',
    'The photo was taken at an angle, so each picture appears as a slightly tilted, skewed quadrilateral rather than an upright rectangle.',
    '',
    'Return every picture that has a name, in reading order: rows from top to bottom, and left to right within a row.',
    'Include a picture even if it isn’t of a person, such as an object or a puppet, when a name is printed with it.',
    'Leave out logos, decorations, and pictures without a name.',
    '',
    'For each one:',
    '- corners: the four corners of the printed picture itself, in order top-left, top-right, bottom-right, bottom-left, each as [y, x] on a 0-1000 scale.',
    '  Place each corner exactly on the picture’s actual corner, where the printed photo meets the page, following the tilt. Leave out the name.',
    ...(borderHint
      ? [
          '  Many playbills print a thin border line around each picture. Where a picture has one, place each corner on the outer edge of that border line.',
        ]
      : []),
    '- name: the performer’s name, joined onto one line.',
    '  Spell it exactly as printed, keeping accents, punctuation, quoted nicknames, and suffixes such as "Jr.".',
    '  Use the capitalization of a normal name, even if the playbill prints it in capitals:',
    '  "MCKINLEY KNUCKLE" is "McKinley Knuckle", and "DESHAWN O\'NEIL" is "DeShawn O\'Neil".',
  ];
  if (knownNames.length) {
    lines.push(
      '',
      'These people are already in the cast. When a headshot is one of them, use the name exactly as written here:',
      ...knownNames.map((name) => `- ${name}`),
    );
  }
  return lines.join('\n');
}

const CAST_LIST_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    roles: {
      type: 'array',
      items: {
        type: 'object',
        properties: { role: { type: 'string' }, name: { type: 'string' } },
        required: ['role', 'name'],
      },
    },
    skipped: { type: 'array', items: { type: 'string' } },
  },
  required: ['roles', 'skipped'],
};

const ZCastListResponse = z.object({
  roles: z.array(z.object({ role: z.string(), name: z.string() })),
  skipped: z.array(z.string()),
});

/** Tuned on real playbills, so check any change to the wording with `pnpm ai:eval:cast` */
const CAST_LIST_PROMPT = `This is a photo of the cast list page from a theater playbill.

List each billing line as rows, in billing order: the order printed on the page. If the cast list is in several columns, read each column top to bottom, left column first.

- Keep each line's role exactly as billed. If one line gives a performer several roles, such as "Waiter / Bellhop / Guard", keep them together as one role, written as printed, in one row.
- If a line names several performers, such as an ensemble, make a row for each performer, in the printed order, all with that line's role. If the role is plural, like "Waiters", change the role to singular, like "Waiter", when splitting into individual performer rows.
- If the same performer is billed on several lines, give them a row for each line, where it's printed.
- For a list of names under a heading such as "Ensemble", the heading is the role.
- Swings are included where they're printed, with the role "Swing".
- Leave out understudies, standbys and alternates, even when the page names the roles they cover. Also leave out dance captains, musicians, the creative team, and notes like "at this performance". List each section you leave out in "skipped".
- Write names and roles with normal capitalization, even when the page prints them in capitals: "MARÍA RODRÍGUEZ" is "María Rodríguez", and "MADELINE ASHTON" is "Madeline Ashton". Keep accents, nicknames and punctuation exactly as printed. Do not convert special characters to unicode.`;

function getCastListPrompt(knownNames: string[]): string {
  if (!knownNames.length) return CAST_LIST_PROMPT;
  // Separated by semicolons, since a name can have a comma, as in "Al Carter, Jr."
  return `${CAST_LIST_PROMPT}

These people are already in the cast. When a printed name is one of them, use this exact spelling: ${knownNames.join('; ')}`;
}

const BIOS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    bios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          firstName: { type: 'string' },
          role: { type: 'string' },
          bio: { type: 'string' },
        },
        required: ['name', 'firstName', 'role', 'bio'],
      },
    },
  },
  required: ['bios'],
};

const ZBiosResponse = z.object({
  bios: z.array(
    z.object({
      name: z.string(),
      firstName: z.string(),
      role: z.string(),
      bio: z.string(),
    }),
  ),
});

/**
 * Tuned on real playbills, so check any change to the wording with `pnpm ai:eval:bios`.
 *
 * The AI copies each bio whole, header included, and `completeBioOpening` takes the header off,
 * beginning with the first name where the text carries on from it. Asked to do that themselves,
 * models added the name before text that stands on its own, as in "Jane is a Broadway: *Wicked*",
 * and asked to start right after the header, they sometimes left out its first words, as in
 * "a Cuban pianist" for "IRVING ADAY O'CONNOR (Piano) is a Cuban pianist".
 *
 * It returns everyone's bio, rather than only the cast's, so that the app, not the AI, decides who
 * is in the cast, and a bio left out by mistake is still there for the user to add.
 */
const BIOS_PROMPT = `These are photos of the bio pages from a theater playbill, in page order. Transcribe every bio on them, in reading order, including bios of people who aren't performers, such as the writers and director.

Read the photos in the order given. Where a page has several columns, read each column top to bottom, left column first.

Each bio begins with a header: the person's name, often in capitals or bold, usually followed by their roles in parentheses or italics. The bio's text follows right after the header.

Bios print the titles of shows and other works in italics, and the italics must be kept: wrap every italic stretch in the text in asterisks, as in "Broadway: *Wicked*, *Hamilton*." Check each line of each bio for slanted letters.

For each bio, return:
- name: the person's name. Write names with normal capitalization, even when the page prints them in capitals: "MARÍA RODRÍGUEZ" is "María Rodríguez", and "MADELINE ASHTON" is "Madeline Ashton". Keep accents, nicknames and punctuation exactly as printed.
- firstName: the name the bio itself calls them by: usually their first name, or the nickname if one is printed in quotes, as in "Tiki" for "TAKIA “TIKI” HOPSON".
- role: the roles printed in the header, as printed, without the wrapping parentheses. Leave it empty if the header has no role.
- bio: the whole bio transcribed exactly as printed, starting with its header, as in "CLAIRE KWON (Claire) is a proud Korean-American" or "STEVEN HUYNH (Oliver). Broadway (OBC): *Maybe Happy Ending*".

Rules for the bio text:
- Transcribe each bio exactly as written, from its header to its last word. Do not add anything that isn't printed, summarize, paraphrase, truncate, attempt to complete, fix, or otherwise modify the text content. Keep every word, in the printed order.
- If the top of a column or page does not begin with a name, it is a continuation of the previous bio. Combine it with the end of the bio from the previous column or page into a single, continuous bio, with correct spacing between the parts.
- If a word is broken across two lines, columns or pages, and that word break is indicated by a hyphen that would not otherwise be part of the word, remove the hyphen and line break to make it a normal, individual word. Keep hyphens that are part of the word, as in "Korean-American".
- If a bio contains multiple paragraphs, separate the paragraphs with a line break.
- Decide what is italic only by the slanted letters on the page, never by whether the words look like a title: a show title printed upright stays plain, and a company, venue or anything else printed in italics gets asterisks. Wrap the whole italic stretch, such as an entire title, even when it contains a comma, and keep upright punctuation outside the asterisks: "Appeared in *Phantom of the Opera*, *Hamilton*, and *Hello, Dolly!*." When only part of a phrase is italic, wrap only that part, as in "Sting's *The Last Ship*". Never swap quotation marks for italics, or italics for quotation marks: titles printed in quotation marks, often TV shows, keep their quotation marks and get no asterisks.
- Keep quotation marks, apostrophes and dashes as printed. Do not convert special characters to unicode.`;

/** High took twice as long without reading any better */
export const BIOS_THINKING_LEVEL = ThinkingLevel.MEDIUM;

/**
 * Bio pages are dense, small print. At the usual detail, models sometimes left out every italic on
 * a page and misread more words.
 */
export const BIOS_MEDIA_RESOLUTION =
  PartMediaResolutionLevel.MEDIA_RESOLUTION_ULTRA_HIGH;

function getBiosPrompt(knownNames: string[]): string {
  if (!knownNames.length) return BIOS_PROMPT;
  // Separated by semicolons, since a name can have a comma, as in "Al Carter, Jr."
  return `${BIOS_PROMPT}

These people are already in the cast: ${knownNames.join('; ')}. When a printed name is one of them, use this exact spelling. Still include everyone else's bio, with their name as printed.`;
}

/** Letters and numbers only, without accents or case, to find a name however it's printed */
const looseLetters = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/**
 * Takes the header off a bio copied whole: the name, however it's capitalized, then the roles and
 * pronouns in parentheses, or the role in italics. Text that doesn't start with the name is kept.
 */
export function removeBioHeader(
  text: string,
  name: string,
  role: string,
): string {
  const target = looseLetters(name);
  if (!target) return text;
  // The shortest start of the text with the name's letters, ending at the end of a word
  let end = -1;
  for (const match of text.matchAll(/[\p{L}\p{N}’'”"]+/gu)) {
    const prefix = looseLetters(text.slice(0, match.index + match[0].length));
    if (prefix === target) {
      end = match.index + match[0].length;
      break;
    }
    if (!target.startsWith(prefix)) break;
  }
  if (end < 0) return text;
  // The period of a suffix such as "Jr." that the name was written without
  let rest = text.slice(end).replace(/^\.(?=\s*\()/, '');
  // Any number of groups, such as "(she/her) (Ensemble, Assistant Dance Captain)"
  rest = rest.replace(/^(?:\s*\([^)]*\))+/u, '');
  if (role) {
    const italicRole = `*${role}*`;
    const trimmed = rest.trimStart();
    if (trimmed.startsWith(italicRole)) rest = trimmed.slice(italicRole.length);
  }
  return rest;
}

/**
 * Begins a bio the way it reads under its header, once the header is taken off. Where the printed text carries on the header's
 * sentence, as in "CLAIRE KWON (Claire) is a proud", it starts with the person's first name:
 * "Claire is a proud". Text that stands on its own, as in "STEVEN HUYNH (Oliver). Broadway: …",
 * is kept as it is, without the punctuation that ended the header: "Broadway: …".
 */
export function completeBioOpening(text: string, firstName: string): string {
  const bio = text
    .trim()
    .replace(/^[.:;]+\s*/, '')
    .trim();
  const name = firstName.trim();
  if (!name) return bio;
  // ", a native of Nashville, is…" follows the name directly, without a space
  if (bio.startsWith(',')) return `${name}${bio}`;
  // Continues mid-sentence: "is thrilled…", "has been…", "recently graduated…"
  if (/^\p{Ll}/u.test(bio)) return `${name} ${bio}`;
  return bio;
}

/** One line per paragraph, with single spaces, as the bio's text is shown and saved */
function tidyBioText(text: string): string {
  return text
    .split(/\n+/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const toFraction = (n: number) => Math.min(Math.max(n / GRID_SCALE, 0), 1);

/**
 * Turns [y, x] grid positions into corners as fractions of the image. Corners that can't be
 * flattened, such as ones out of order, become the upright rectangle around them instead, so the
 * headshot and its name are kept for the user to adjust.
 */
function toCorners(pairs: [number, number][]): FoundHeadshot['corners'] | null {
  const [tl, tr, br, bl]: Point[] = pairs.map(([y, x]) => ({
    x: toFraction(x),
    y: toFraction(y),
  }));
  const corners = [tl, tr, br, bl] as const;
  if (isShapeValid(createStraightShape(corners))) return [tl, tr, br, bl];

  const left = Math.min(...corners.map((p) => p.x));
  const right = Math.max(...corners.map((p) => p.x));
  const top = Math.min(...corners.map((p) => p.y));
  const bottom = Math.max(...corners.map((p) => p.y));
  if (right - left <= 0 || bottom - top <= 0) return null;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

/** The most schema errors to log for one reply, since one mistake can repeat for every item */
const MAX_LOGGED_ISSUES = 5;

/** Where a reply didn't match its schema: "bios.3.role: Invalid input: expected string, received null" */
function describeIssues({ issues }: z.ZodError): string {
  const shown = issues
    .slice(0, MAX_LOGGED_ISSUES)
    .map(({ path, message }) => `${path.join('.') || 'top level'}: ${message}`);
  const more = issues.length - shown.length;
  return [...shown, ...(more > 0 ? [`and ${more} more`] : [])].join('; ');
}

function parseResponse<T>(text: string | undefined, schema: z.ZodType<T>): T {
  if (!text?.trim()) throw new AiResponseError('empty reply');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // The syntax error's own message is left out because it quotes the reply, which has names in it
    throw new AiResponseError('invalid JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new AiResponseError(`wrong shape: ${describeIssues(parsed.error)}`);
  }
  return parsed.data;
}

/**
 * Reads the AI's reply to the headshots prompt. Drops any headshot without a name, or whose
 * corners enclose nothing, since it can't be cropped.
 */
export function parseHeadshotsResponse(
  text: string | undefined,
): FoundHeadshot[] {
  return parseResponse(text, ZHeadshotsResponse).headshots.flatMap(
    ({ name, corners }) => {
      const tidiedName = tidyName(name);
      const found = toCorners(corners);
      return found && tidiedName ? [{ name: tidiedName, corners: found }] : [];
    },
  );
}

/** Reads the AI's reply to the cast list prompt. Drops any row without a name. */
export function parseCastListResponse(
  text: string | undefined,
): Omit<FindCastListResult, 'model'> {
  const { roles, skipped } = parseResponse(text, ZCastListResponse);
  // An accent can be stored in two ways that look the same, and NFC is the one keyboards type.
  // Without this, a name could look identical to a cast member's and not match it.
  const tidy = (value: string) => tidyName(value.normalize('NFC'));
  return {
    roles: roles
      .map(({ role, name }) => ({ role: tidy(role), name: tidy(name) }))
      .filter(({ name }) => name),
    skipped: skipped.map((section) => section.trim()).filter(Boolean),
  };
}

/**
 * Reads the AI's reply to the bios prompt, beginning each bio with the person's first name where
 * its text carries on from the header. Drops any bio without a name or text.
 */
export function parseBiosResponse(
  text: string | undefined,
): Pick<FindBiosResult, 'bios'> {
  const { bios } = parseResponse(text, ZBiosResponse);
  // See `parseCastListResponse` for why NFC
  const tidy = (value: string) => tidyName(value.normalize('NFC'));
  return {
    bios: bios.flatMap(({ name, firstName, role, bio }) => {
      const tidiedName = tidy(name);
      // Without the parentheses around it, if they were left on
      const tidiedRole = tidy(role)
        .replace(/^\((.*)\)$/, '$1')
        .trim();
      const fullBio = tidyBioText(
        completeBioOpening(
          removeBioHeader(bio.normalize('NFC'), tidiedName, tidiedRole),
          // The first word of the name if the AI gave none
          tidy(firstName) || (tidiedName.split(' ')[0] ?? ''),
        ),
      );
      if (!tidiedName || !fullBio) return [];
      return [{ name: tidiedName, role: tidiedRole, bio: fullBio }];
    }),
  };
}

/**
 * The usage limits that Gemini says were reached, by its own names for them, which tell apart
 * requests and tokens: "GenerateContentInputTokensPerModelPerMinute-FreeTier"
 */
function getReachedLimits(error: unknown): string[] {
  if (!(error instanceof ApiError) || error.status !== 429) return [];
  // The library puts Gemini's whole JSON reply in the message
  const matches = error.message.matchAll(/"quotaId":\s*"([^"]+)"/g);
  return [...new Set(Array.from(matches, ([, quotaId]) => quotaId))];
}

/** Whether the same request could work in a moment */
function isTemporary(error: unknown): boolean {
  if (error instanceof ApiError)
    return error.status === 408 || error.status >= 500;
  if (!(error instanceof Error)) return false;
  // The request timed out, or `fetch` couldn't connect or lost the connection
  return (
    ['AbortError', 'TimeoutError'].includes(error.name) ||
    (error instanceof TypeError &&
      /fetch failed|terminated/.test(error.message))
  );
}

const isOverloaded = (error: AiUnavailableError | AiResponseError) =>
  error instanceof AiUnavailableError && error.reason === 'overloaded';

/** Sorts out why a request failed, keeping the original error as the cause */
function toUnavailableError(error: unknown): AiUnavailableError {
  let reason: AiUnavailableReason = isTemporary(error)
    ? 'overloaded'
    : 'failed';
  if (error instanceof ApiError && error.status === 429) {
    reason = error.message.includes('PerDay') ? 'dayLimit' : 'minuteLimit';
  }
  return new AiUnavailableError(reason, undefined, error);
}

/** The reason a try failed, for the logs, with what set it off: "overloaded (timed out)" */
function describeFailure({ reason, message, cause }: AiUnavailableError) {
  const limits = getReachedLimits(cause);
  if (limits.length) return `${reason} (limit reached: ${limits.join(', ')})`;
  if (cause instanceof ApiError) return `${reason} (HTTP ${cause.status})`;
  if (!(cause instanceof Error)) return `${reason} (${message})`;
  return ['AbortError', 'TimeoutError'].includes(cause.name)
    ? `${reason} (timed out)`
    : `${reason} (${cause.message})`;
}

/**
 * Why a reply couldn't be read, for the logs, without any of its text. An empty reply usually means
 * Gemini blocked its own answer, such as with "RECITATION" for text too close to something published.
 */
function describeUnreadable(
  { problem }: AiResponseError,
  { text, stopReason, usage }: AiResponse,
): string {
  const details = [
    ...(text ? [formatCount(text.length, 'character')] : []),
    `stop reason: ${stopReason ?? 'none given'}`,
    ...(usage ? [describeUsage(usage)] : []),
  ];
  return `${problem} (${details.join(', ')})`;
}

const describeUsage = ({ input, output, thinking }: AiUsage) =>
  `tokens: ${input} in, ${output} out, of which ${thinking} thinking`;

const findBlocked = (errors: (AiUnavailableError | AiResponseError)[]) =>
  errors.find((error) => error instanceof AiResponseError && error.blockedBy);

/**
 * The error to show when models failed in different ways: one that says Gemini blocked the page,
 * since trying again won't fix that, or else whichever could work again soonest
 */
function getErrorToShow(
  errors: (AiUnavailableError | AiResponseError)[],
): AiUnavailableError | AiResponseError {
  const blocked = findBlocked(errors);
  if (blocked) return blocked;
  // Asking again right away often gets a readable reply
  const unreadable = errors.find((error) => error instanceof AiResponseError);
  if (unreadable) return unreadable;
  const order: AiUnavailableReason[] = [
    'overloaded',
    'minuteLimit',
    'dayLimit',
    'failed',
  ];
  const [soonest] = errors
    .filter((error) => error instanceof AiUnavailableError)
    .toSorted((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason));
  return soonest;
}

function createAiService(config: AiConfig) {
  let client: AiClient | undefined = config.client;

  // Created on first use rather than on import so the app can build and run without a key
  function getClient(): AiClient {
    if (client) return client;
    if (!config.apiKey) {
      throw new AiUnavailableError(
        'failed',
        'The GEMINI_API_KEY environment variable is missing',
      );
    }
    client = createGeminiClient(config.apiKey);
    return client;
  }

  async function generateJson({
    images,
    prompt,
    schema,
    model,
    mediaResolution,
    thinkingLevel,
    timeoutMs,
    signal,
  }: {
    /** In the order the prompt describes them, such as page order */
    images: AiImage[];
    prompt: string;
    schema: object;
    model: string;
    mediaResolution?: PartMediaResolutionLevel;
    /** Instead of the model's own default */
    thinkingLevel?: ThinkingLevel;
    /** Instead of the client's own timeout */
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<AiResponse> {
    try {
      return await getClient().generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              ...images.map((image) => ({
                inlineData: {
                  data: Buffer.from(image.data).toString('base64'),
                  mimeType: image.mimeType,
                },
                ...(mediaResolution && {
                  mediaResolution: { level: mediaResolution },
                }),
              })),
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          ...(thinkingLevel && { thinkingConfig: { thinkingLevel } }),
          ...(timeoutMs && { httpOptions: { timeout: timeoutMs } }),
          ...(signal && { abortSignal: signal }),
        },
      });
    } catch (error) {
      if (error instanceof AiUnavailableError) throw error;
      signal?.throwIfAborted();
      throw toUnavailableError(error);
    }
  }

  /**
   * Runs `request` with the task's models in turn until one gives an answer that `parse` can read,
   * then again with the ones that were overloaded, after a wait. A model at its usage limit isn't
   * tried again, nor is one whose reply couldn't be read, since it often fails on the same photos
   * again, and slowly.
   *
   * A model chosen in the call, or for the task in the config, is tried only once, with the
   * client's usual timeout: the precise model allows too few requests a day to retry on its own.
   *
   * Stops, rejecting, once `signal` is aborted.
   */
  async function generateForTask<T>(
    task: AiTask,
    { model: chosen, signal }: { model?: string; signal?: AbortSignal },
    log: AiLog,
    request: ModelRequest,
    parse: (text: string | undefined) => T,
  ): Promise<{ result: T; model: string }> {
    let tries = 0;
    const tryModel = async (model: string, timeoutMs?: number) => {
      const label = `Try ${++tries}: ${model}`;
      const started = Date.now();
      try {
        const response = await request(model, timeoutMs);
        const { text, usage, cached } = response;
        let result: T;
        try {
          result = parse(text);
        } catch (error) {
          if (error instanceof AiResponseError) {
            log.warn(
              `${label} failed after ${formatSecondsSince(started)}: ${describeUnreadable(error, response)}`,
            );
            throw new AiResponseError(error.problem, response.stopReason);
          }
          throw error;
        }
        await response.save?.();
        log.info(
          cached
            ? `${label} answered from the local cache`
            : `${label} answered in ${formatSecondsSince(started)}${usage ? ` (${describeUsage(usage)})` : ''}`,
        );
        return { result, model };
      } catch (error) {
        if (error instanceof AiUnavailableError) {
          log.warn(
            `${label} failed after ${formatSecondsSince(started)}: ${describeFailure(error)}`,
            // The original error, for anything the description leaves out
            ...(error.cause ? [error.cause] : []),
          );
        } else if (signal?.aborted) {
          log.info(
            `${label} was cancelled after ${formatSecondsSince(started)}`,
          );
        }
        throw error;
      }
    };

    const only = chosen ?? config.models?.[task];
    if (only) return tryModel(only);

    const deadline = Date.now() + TASK_TIME_LIMIT_MS;
    /** How each model last failed */
    const errors = new Map<string, AiUnavailableError | AiResponseError>();
    let models: readonly string[] = TASK_MODELS[task];
    const [first] = models;
    const prefersFirst = FIRST_MODEL_PREFERRED.has(task);
    const delays = [0, ...(config.retryDelaysMs ?? RETRY_DELAYS_MS)];

    for (const [round, delay] of delays.entries()) {
      const isLastRound = round === delays.length - 1;
      // Whether the backups wait for a later round, while the first model may answer in a moment
      const holdsBackOthers =
        prefersFirst && !isLastRound && models.includes(first);
      if (deadline - Date.now() < delay + MIN_TRY_MS) {
        log.warn('Too little time left to try again');
        break;
      }
      if (delay) {
        log.info(
          `Waiting ${delay / 1000}s, then trying ${holdsBackOthers ? first : models.join(' and ')} again`,
        );
        await sleep(delay, undefined, { signal });
      }

      for (const [i, model] of models.entries()) {
        const timeLeft = deadline - Date.now();
        if (timeLeft < MIN_TRY_MS) break;
        const leavesTimeForOthers =
          prefersFirst && model === first && models.length > 1;
        const timeoutMs = Math.min(
          FAST_REQUEST_TIMEOUT_MS,
          leavesTimeForOthers ? timeLeft - BACKUP_RESERVE_MS : timeLeft,
        );
        if (timeoutMs < MIN_TRY_MS) {
          log.info(
            `Too little time left to try ${model} and still try the others`,
          );
          continue;
        }
        if (i > 0) log.info(`Switching to ${model}`);
        try {
          return await tryModel(model, timeoutMs);
        } catch (error) {
          if (
            !(
              error instanceof AiUnavailableError ||
              error instanceof AiResponseError
            )
          )
            throw error;
          errors.set(model, error);
          // Only busy, so it's tried again before the backups. A limit or other failure won't pass.
          if (holdsBackOthers && model === first && isOverloaded(error)) break;
        }
      }

      // Kept: the overloaded ones, and any held back without being tried
      models = models.filter((model) => {
        const error = errors.get(model);
        return !error || isOverloaded(error);
      });
      if (!models.length) throw getErrorToShow([...errors.values()]);
    }
    throw (
      findBlocked([...errors.values()]) ?? new AiUnavailableError('overloaded')
    );
  }

  /**
   * Gets an answer about one or more photos for a task and reads it with `parse`, logging the
   * request from start to finish. `describe` sums up the result in the logs, without any names.
   */
  async function runTask<T extends object>(
    task: AiTask,
    images: AiImage[],
    options: { knownNames?: string[]; model?: string; signal?: AbortSignal },
    {
      request,
      parse,
      describe,
    }: {
      request: ModelRequest;
      parse: (text: string | undefined) => T;
      describe: (result: T) => string;
    },
  ): Promise<T & { model: string }> {
    const log = createAiLog(task, config.logger ?? console);
    const started = Date.now();
    // Logged up front as well as at the end, so a request the platform cuts off still leaves a trace
    const kilobytes = Math.round(
      images.reduce((total, { data }) => total + data.byteLength, 0) / 1024,
    );
    const photos =
      images.length === 1
        ? `a ${kilobytes} KB photo`
        : `${images.length} photos (${kilobytes} KB in all)`;
    log.info(
      `Started with ${photos} and ${formatCount(options.knownNames?.length ?? 0, 'known name')}`,
    );
    try {
      const { result, model } = await generateForTask(
        task,
        options,
        log,
        request,
        parse,
      );
      log.info(
        `Finished in ${formatSecondsSince(started)}: ${describe(result)} from ${model}`,
      );
      return { ...result, model };
    } catch (error) {
      const time = formatSecondsSince(started);
      if (options.signal?.aborted) {
        log.info(`Cancelled after ${time}, because the user left`);
      } else if (error instanceof AiUnavailableError) {
        // Each try's own error is already logged
        log.error(`Gave up after ${time}: ${error.reason}`);
      } else if (error instanceof AiResponseError) {
        log.error(
          `Gave up after ${time}: ${error.blockedBy ? `blocked (${error.blockedBy})` : 'unreadable reply'}`,
        );
      } else {
        log.error(`Failed after ${time}`, error);
      }
      throw error;
    }
  }

  const service = {
    /**
     * Finds the corners of each headshot on a photo of a playbill's headshot page, with the name
     * under it. `knownNames` are the cast members already added, whose spelling the AI should reuse.
     * Unless a model is chosen, tries the others for the task if the first is unavailable.
     * Aborting `signal` cancels the request and any more tries.
     * `mediaResolution` sends the photo at more or less detail, and `borderHint` describes printed
     * borders in the prompt, for comparing in `pnpm ai:eval`.
     */
    async findHeadshots(
      image: AiImage,
      options: {
        knownNames?: string[];
        model?: string;
        mediaResolution?: PartMediaResolutionLevel;
        borderHint?: boolean;
        signal?: AbortSignal;
      } = {},
    ): Promise<FindHeadshotsResult> {
      return runTask('headshots', [image], options, {
        request: (model, timeoutMs) =>
          generateJson({
            images: [image],
            prompt: getHeadshotsPrompt(options.knownNames ?? [], {
              borderHint: options.borderHint,
            }),
            schema: HEADSHOTS_RESPONSE_SCHEMA,
            model,
            mediaResolution: options.mediaResolution,
            timeoutMs,
            signal: options.signal,
          }),
        parse: (text) => ({ headshots: parseHeadshotsResponse(text) }),
        describe: ({ headshots }) => formatCount(headshots.length, 'headshot'),
      });
    },

    /**
     * Reads the roles on a photo of a playbill's cast list, in billing order, with a row for each
     * person in each role. `knownNames` are the cast members already added, whose spelling the AI
     * should reuse. Unless a model is chosen, tries the others for the task if the first is unavailable.
     * Aborting `signal` cancels the request and any more tries.
     */
    async findCastList(
      image: AiImage,
      options: {
        knownNames?: string[];
        model?: string;
        signal?: AbortSignal;
      } = {},
    ): Promise<FindCastListResult> {
      return runTask('castList', [image], options, {
        request: (model, timeoutMs) =>
          generateJson({
            images: [image],
            prompt: getCastListPrompt(options.knownNames ?? []),
            schema: CAST_LIST_RESPONSE_SCHEMA,
            model,
            // Minimal thinking dropped accents from names in testing, low was sufficient
            thinkingLevel: ThinkingLevel.LOW,
            timeoutMs,
            signal: options.signal,
          }),
        parse: parseCastListResponse,
        describe: ({ roles, skipped }) =>
          `${formatCount(roles.length, 'role')} and ${formatCount(skipped.length, 'skipped section')}`,
      });
    },

    /**
     * Reads every bio on photos of a playbill's bio pages, in page order, including the bios of
     * anyone who isn't in the cast. A bio continued on the next column or photo is joined into one.
     * `knownNames` are the cast members already added, whose spelling the AI should reuse.
     * Unless a model is chosen, tries the others for the task if the first is unavailable.
     * Aborting `signal` cancels the request and any more tries. `thinkingLevel` and
     * `mediaResolution` are for comparing settings in `pnpm ai:eval:bios`.
     */
    async findBios(
      images: AiImage[],
      options: {
        knownNames?: string[];
        model?: string;
        thinkingLevel?: ThinkingLevel;
        mediaResolution?: PartMediaResolutionLevel;
        signal?: AbortSignal;
      } = {},
    ): Promise<FindBiosResult> {
      const result = await runTask('bios', images, options, {
        request: (model, timeoutMs) =>
          generateJson({
            images,
            prompt: getBiosPrompt(options.knownNames ?? []),
            schema: BIOS_RESPONSE_SCHEMA,
            model,
            mediaResolution: options.mediaResolution ?? BIOS_MEDIA_RESOLUTION,
            thinkingLevel: options.thinkingLevel ?? BIOS_THINKING_LEVEL,
            timeoutMs,
            signal: options.signal,
          }),
        parse: parseBiosResponse,
        describe: ({ bios }) => formatCount(bios.length, 'bio'),
      });
      return {
        ...result,
        isBackupModel: isBackupModel(
          'bios',
          result.model,
          options.model ?? config.models?.bios,
        ),
      };
    },
  };

  return service;
}

/** A Gemini client that fails a stuck request before the route's maxDuration */
export function createGeminiClient(apiKey: string): AiClient {
  const gemini = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  });
  return {
    async generateContent(params) {
      const response = await gemini.models.generateContent(params);
      const usage = response.usageMetadata;
      const thinking = usage?.thoughtsTokenCount ?? 0;
      // A blocked prompt has no candidates, so its reason is given separately
      const stopReason =
        response.promptFeedback?.blockReason ??
        response.candidates?.[0]?.finishReason;
      return {
        text: response.text,
        ...(stopReason && { stopReason }),
        ...(usage && {
          usage: {
            input: usage.promptTokenCount ?? 0,
            output: (usage.candidatesTokenCount ?? 0) + thinking,
            thinking,
          },
        }),
      };
    },
  };
}

/**
 * In development, GEMINI_CACHE_DIR saves each answer and reuses it for the same request, so
 * working on the app doesn't use up the free tier's few requests a day. Never in production.
 */
function getDefaultClient(): AiClient | undefined {
  const { GEMINI_API_KEY, GEMINI_CACHE_DIR, NODE_ENV } = process.env;
  if (!GEMINI_API_KEY || !GEMINI_CACHE_DIR || NODE_ENV === 'production')
    return undefined;
  return createCachingAiClient(
    createGeminiClient(GEMINI_API_KEY),
    GEMINI_CACHE_DIR,
  );
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the GEMINI_API_KEY and optional GEMINI_HEADSHOTS_MODEL, GEMINI_CAST_LIST_MODEL,
 * GEMINI_BIOS_MODEL and GEMINI_CACHE_DIR environment variables
 */
export default createAiService({
  apiKey: process.env.GEMINI_API_KEY,
  models: {
    headshots: process.env.GEMINI_HEADSHOTS_MODEL || undefined,
    castList: process.env.GEMINI_CAST_LIST_MODEL || undefined,
    bios: process.env.GEMINI_BIOS_MODEL || undefined,
  },
  client: getDefaultClient(),
});

/**
 * Factory function to create a new AI service with custom settings
 * Use this for testing or scripts
 */
export { createAiService };
