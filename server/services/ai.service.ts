import {
  ApiError,
  type GenerateContentParameters,
  GoogleGenAI,
  type PartMediaResolutionLevel,
} from '@google/genai';
import { z } from 'zod';
import { createStraightShape, isShapeValid } from '@/lib/crop-image';
import { tidyName } from '@/lib/match-names';
import { AppError } from '@/server/errors';
import { createCachingAiClient } from '@/server/services/ai-cache';
import type { AiImageType, FindHeadshotsResult, FoundHeadshot } from '@/types/ai';
import type { Point } from '@/types/image';

/**
 * The models for each AI task, tried in order: the next only when one is overloaded, which happens
 * often on the free tier, and never for a usage limit, which would be getting around it. Tasks
 * start with different models where they can, so each uses its own free allowance. A task's
 * `GEMINI_<TASK>_MODEL` environment variable, or a model chosen in the call, replaces its list.
 * Compare models on real photos with `pnpm ai:eval` before changing one.
 */
const TASK_MODELS = {
  /**
   * The corners are rough on their own, but the browser snaps them to each picture's printed edge
   * (`lib/snap-corners.ts`), which makes them as accurate as the precise model's, on a free
   * allowance of hundreds of requests a day rather than a few. See `pnpm ai:eval --snap`.
   */
  headshots: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
} as const satisfies Record<string, readonly string[]>;

export type AiTask = keyof typeof TASK_MODELS;

export const HEADSHOTS_MODEL = TASK_MODELS.headshots[0];
export const HEADSHOTS_FALLBACK_MODEL = TASK_MODELS.headshots[1];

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

export interface AiImage {
  data: Uint8Array;
  mimeType: AiImageType;
}

/** The one Gemini call the service makes, so a test or script can supply its own */
/** Tokens one request used, as Gemini bills them. Thinking is billed as output. */
export interface AiUsage {
  input: number;
  /** The answer and the thinking together */
  output: number;
  thinking: number;
}

export interface AiClient {
  generateContent(
    params: GenerateContentParameters,
  ): Promise<{ text: string | undefined; usage?: AiUsage }>;
}

interface AiConfig {
  apiKey?: string;
  /** A model for a task, tried instead of its usual list */
  models?: Partial<Record<AiTask, string>>;
  /** Used instead of a Gemini client made from `apiKey` */
  client?: AiClient;
}

/** The AI can't be reached: there's no API key, or the request failed */
export class AiUnavailableError extends AppError {
  /** `overloaded`: the servers are busy, or didn't answer in time. `limited`: a usage limit was reached. */
  readonly reason: 'overloaded' | 'limited';

  constructor(
    message = 'AI is not available right now',
    { reason = 'overloaded' }: { reason?: 'overloaded' | 'limited' } = {},
  ) {
    super({ message, statusCode: 503 });
    this.name = 'AiUnavailableError';
    this.reason = reason;
  }
}

/** The AI replied, but not in the shape that was asked for */
export class AiResponseError extends AppError {
  constructor(message = 'The AI returned something unexpected. Please try again.') {
    super({ message, statusCode: 502 });
    this.name = 'AiResponseError';
  }
}

/** Gemini gives positions as [y, x] on a 0-1000 grid, whatever the image's size or shape */
const GRID_SCALE = 1000;

const CORNERS_SCHEMA = {
  type: 'array',
  minItems: 4,
  maxItems: 4,
  items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'integer' } },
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
function getHeadshotsPrompt(knownNames: string[], { borderHint = false } = {}): string {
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

const toFraction = (n: number) => Math.min(Math.max(n / GRID_SCALE, 0), 1);

/**
 * Turns [y, x] grid positions into corners as fractions of the image. Corners that can't be
 * flattened, such as ones out of order, become the upright rectangle around them instead, so the
 * headshot and its name are kept for the user to adjust.
 */
function toCorners(pairs: [number, number][]): FoundHeadshot['corners'] | null {
  const [tl, tr, br, bl]: Point[] = pairs.map(([y, x]) => ({ x: toFraction(x), y: toFraction(y) }));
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

/**
 * Reads the AI's reply to the headshots prompt. Drops any headshot without a name, or whose
 * corners enclose nothing, since it can't be cropped.
 */
export function parseHeadshotsResponse(text: string | undefined): FoundHeadshot[] {
  let json: unknown;
  try {
    json = JSON.parse(text ?? '');
  } catch {
    throw new AiResponseError();
  }
  const parsed = ZHeadshotsResponse.safeParse(json);
  if (!parsed.success) throw new AiResponseError();

  return parsed.data.headshots.flatMap(({ name, corners }) => {
    const tidiedName = tidyName(name);
    const found = toCorners(corners);
    return found && tidiedName ? [{ name: tidiedName, corners: found }] : [];
  });
}

function createAiService(config: AiConfig) {
  let client: AiClient | undefined = config.client;

  // Created on first use rather than on import so the app can build and run without a key
  function getClient(): AiClient {
    if (client) return client;
    if (!config.apiKey) {
      throw new AiUnavailableError('The GEMINI_API_KEY environment variable is missing');
    }
    client = createGeminiClient(config.apiKey);
    return client;
  }

  async function generateJson({
    image,
    prompt,
    schema,
    model,
    mediaResolution,
    timeoutMs,
  }: {
    image: AiImage;
    prompt: string;
    schema: object;
    model: string;
    mediaResolution?: PartMediaResolutionLevel;
    /** Instead of the client's own timeout */
    timeoutMs?: number;
  }): Promise<string | undefined> {
    try {
      const response = await getClient().generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: Buffer.from(image.data).toString('base64'),
                  mimeType: image.mimeType,
                },
                ...(mediaResolution && { mediaResolution: { level: mediaResolution } }),
              },
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          ...(timeoutMs && { httpOptions: { timeout: timeoutMs } }),
        },
      });
      return response.text;
    } catch (error) {
      if (error instanceof AiUnavailableError) throw error;
      console.error('Gemini request failed:', error);
      if (error instanceof ApiError && error.status === 429) {
        // The free tier limits requests per minute and per day, and says which in the message
        throw new AiUnavailableError(
          error.message.includes('PerDay')
            ? 'The AI’s daily limit has been reached. Please try again tomorrow.'
            : 'The AI is busy. Please wait a minute and try again.',
          { reason: 'limited' },
        );
      }
      throw new AiUnavailableError();
    }
  }

  /**
   * Runs `request` with the task's models in turn, moving on only when one is overloaded. A model
   * chosen in the call, or for the task in the config, is the only one tried, with the client's
   * usual timeout. Otherwise each try gets a short one, so every model can be tried in time.
   */
  async function generateForTask(
    task: AiTask,
    chosen: string | undefined,
    request: (model: string, timeoutMs: number | undefined) => Promise<string | undefined>,
  ): Promise<{ text: string | undefined; model: string }> {
    const only = chosen ?? config.models?.[task];
    const [first, ...rest] = only ? [only] : TASK_MODELS[task];
    let model: string = first;
    for (let i = 0; ; i++) {
      try {
        return { text: await request(model, only ? undefined : FAST_REQUEST_TIMEOUT_MS), model };
      } catch (error) {
        const next = rest[i];
        if (!next || !(error instanceof AiUnavailableError) || error.reason !== 'overloaded') {
          throw error;
        }
        console.warn(`${model} is overloaded, trying ${next}`);
        model = next;
      }
    }
  }

  const service = {
    /**
     * Finds the corners of each headshot on a photo of a playbill's headshot page, with the name
     * under it. `knownNames` are the cast members already added, whose spelling the AI should reuse.
     * Unless a model is chosen, tries the fallback model if the first is overloaded.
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
      } = {},
    ): Promise<FindHeadshotsResult> {
      const { text, model } = await generateForTask('headshots', options.model, (model, timeoutMs) =>
        generateJson({
          image,
          prompt: getHeadshotsPrompt(options.knownNames ?? [], { borderHint: options.borderHint }),
          schema: HEADSHOTS_RESPONSE_SCHEMA,
          model,
          mediaResolution: options.mediaResolution,
          timeoutMs,
        }),
      );
      return { headshots: parseHeadshotsResponse(text), model };
    },
  };

  return service;
}

/** A Gemini client that fails a stuck request before the route's maxDuration */
export function createGeminiClient(apiKey: string): AiClient {
  const gemini = new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
  return {
    async generateContent(params) {
      const response = await gemini.models.generateContent(params);
      const usage = response.usageMetadata;
      const thinking = usage?.thoughtsTokenCount ?? 0;
      return {
        text: response.text,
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
  if (!GEMINI_API_KEY || !GEMINI_CACHE_DIR || NODE_ENV === 'production') return undefined;
  return createCachingAiClient(createGeminiClient(GEMINI_API_KEY), GEMINI_CACHE_DIR);
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the GEMINI_API_KEY and optional GEMINI_HEADSHOTS_MODEL and GEMINI_CACHE_DIR environment variables
 */
export default createAiService({
  apiKey: process.env.GEMINI_API_KEY,
  models: { headshots: process.env.GEMINI_HEADSHOTS_MODEL || undefined },
  client: getDefaultClient(),
});

/**
 * Factory function to create a new AI service with custom settings
 * Use this for testing or scripts
 */
export { createAiService };
