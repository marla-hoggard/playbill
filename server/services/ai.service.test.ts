import { describe, it, expect, vi, afterEach } from 'vitest';
import { ApiError } from '@google/genai';

const generateContent = vi.fn();

// Stands in for Gemini, so a test can choose how a request fails
vi.mock('@google/genai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@google/genai')>()),
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

import {
  AiResponseError,
  AiUnavailableError,
  CAST_LIST_FALLBACK_MODEL,
  CAST_LIST_MODEL,
  createAiService,
  createGeminiClient,
  HEADSHOTS_FALLBACK_MODEL,
  HEADSHOTS_MODEL,
  parseCastListResponse,
  parseHeadshotsResponse,
  PRECISE_HEADSHOTS_MODEL,
} from '@/server/services/ai.service';

const reply = (headshots: unknown[]) => JSON.stringify({ headshots });

/** [y, x] pairs on Gemini's 0-1000 grid for a tilted picture: top left, top right, bottom right, bottom left */
const TILTED = [
  [100, 250],
  [110, 400],
  [300, 390],
  [290, 240],
];
/** The same picture's upright corners, as [y, x] pairs */
const upright = (top: number, left: number, bottom: number, right: number) => [
  [top, left],
  [top, right],
  [bottom, right],
  [bottom, left],
];

/** Collects log lines, checking that each starts with the same label, and leaving it out */
function createTestLogger() {
  const all: string[] = [];
  const write = (level: string) =>
    vi.fn((line: string) => {
      all.push(`${level}: ${line}`);
    });
  const logger = { info: write('info'), warn: write('warn'), error: write('error') };
  return {
    logger,
    lines: () => {
      const labels = all.map((line) => /\[ai \w+ \w{4}\] /.exec(line)?.[0]);
      expect(new Set(labels).size).toBe(1);
      return all.map((line) => line.replace(labels[0] ?? '', ''));
    },
  };
}

describe('AI Service', () => {
  describe('parseHeadshotsResponse', () => {
    it('turns [y, x] corners on a 0-1000 grid into fractions of the image', () => {
      const headshots = parseHeadshotsResponse(
        reply([{ name: 'Jackie Burns', corners: TILTED }]),
      );

      expect(headshots).toEqual([
        {
          name: 'Jackie Burns',
          corners: [
            { x: 0.25, y: 0.1 },
            { x: 0.4, y: 0.11 },
            { x: 0.39, y: 0.3 },
            { x: 0.24, y: 0.29 },
          ],
        },
      ]);
    });

    it('keeps the order the AI gave', () => {
      const headshots = parseHeadshotsResponse(
        reply([
          { name: 'B', corners: upright(500, 0, 600, 100) },
          { name: 'A', corners: upright(0, 0, 100, 100) },
        ]),
      );

      expect(headshots.map(({ name }) => name)).toEqual(['B', 'A']);
    });

    it('clamps corners that run past the edge of the image', () => {
      const [headshot] = parseHeadshotsResponse(
        reply([{ name: 'Ian Liberto', corners: upright(-20, 900, 400, 1012) }]),
      );

      expect(headshot.corners).toEqual([
        { x: 0.9, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 0.4 },
        { x: 0.9, y: 0.4 },
      ]);
    });

    it('uses the upright rectangle around corners that are out of order, keeping the name', () => {
      const [first, second, third, fourth] = TILTED;
      const [headshot] = parseHeadshotsResponse(
        reply([{ name: 'Mixed Up', corners: [first, third, second, fourth] }]),
      );

      expect(headshot).toEqual({
        name: 'Mixed Up',
        corners: [
          { x: 0.24, y: 0.1 },
          { x: 0.4, y: 0.1 },
          { x: 0.4, y: 0.3 },
          { x: 0.24, y: 0.3 },
        ],
      });
    });

    it('drops corners that enclose nothing, which have nothing to crop', () => {
      const headshots = parseHeadshotsResponse(
        reply([
          { name: 'Flat', corners: upright(200, 100, 200, 300) },
          { name: 'Outside', corners: upright(1100, 100, 1200, 300) },
          { name: 'Kept', corners: upright(0, 0, 100, 100) },
        ]),
      );

      expect(headshots.map(({ name }) => name)).toEqual(['Kept']);
    });

    it('tidies names and drops blank ones', () => {
      const headshots = parseHeadshotsResponse(
        reply([
          { name: '  Kristen   Beth\nWilliams ', corners: upright(0, 0, 100, 100) },
          { name: 'Takia “ Tiki” Hopson', corners: upright(0, 200, 100, 300) },
          { name: '   ', corners: upright(0, 400, 100, 500) },
        ]),
      );

      expect(headshots.map(({ name }) => name)).toEqual([
        'Kristen Beth Williams',
        'Takia “Tiki” Hopson',
      ]);
    });

    it('returns an empty list when the page has no headshots', () => {
      expect(parseHeadshotsResponse(reply([]))).toEqual([]);
    });

    it.each([
      ['no reply', undefined],
      ['text that is not JSON', 'Sorry, I can’t help with that'],
      ['the wrong shape', JSON.stringify({ people: [] })],
      ['three corners', reply([{ name: 'A', corners: TILTED.slice(0, 3) }])],
    ])('throws an AiResponseError for %s', (_, text) => {
      expect(() => parseHeadshotsResponse(text)).toThrow(AiResponseError);
    });
  });

  describe('findHeadshots', () => {
    const image = { data: new Uint8Array(), mimeType: 'image/jpeg' as const };

    it('returns the headshots and the model that found them', async () => {
      generateContent.mockResolvedValue({
        text: reply([{ name: 'Ian Liberto', corners: upright(0, 0, 500, 500) }]),
      });
      const service = createAiService({ apiKey: 'test', models: { headshots: 'test-model' } });

      const result = await service.findHeadshots(image);

      expect(result).toEqual({
        headshots: [
          {
            name: 'Ian Liberto',
            corners: [
              { x: 0, y: 0 },
              { x: 0.5, y: 0 },
              { x: 0.5, y: 0.5 },
              { x: 0, y: 0.5 },
            ],
          },
        ],
        model: 'test-model',
      });
    });

    it.each([
      ['GenerateRequestsPerDayPerProjectPerModel-FreeTier', 'dayLimit'],
      ['GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 'minuteLimit'],
      ['GenerateContentInputTokensPerModelPerMinute-FreeTier', 'minuteLimit'],
    ] as const)('explains and logs a usage limit: %s', async (quotaId, reason) => {
      const { logger, lines } = createTestLogger();
      const message = JSON.stringify({ error: { details: [{ violations: [{ quotaId }] }] } });
      const error = new ApiError({ message, status: 429 });
      generateContent.mockRejectedValue(error);
      const service = createAiService({ apiKey: 'test', logger });

      await expect(service.findHeadshots(image)).rejects.toMatchObject({ reason });
      expect(lines()).toContain(
        `warn: Try 1: ${HEADSHOTS_MODEL} failed after 0.0s: ${reason} (limit reached: ${quotaId})`,
      );
      expect(logger.warn).toHaveBeenCalledWith(expect.any(String), error);
    });

    describe('when the first model is unavailable', () => {
      const overloaded = new ApiError({ message: 'Overloaded', status: 503 });
      const models = () => generateContent.mock.calls.map(([params]) => params.model);

      it('tries the fallback model, each with a short timeout', async () => {
        generateContent.mockReset();
        generateContent
          .mockRejectedValueOnce(overloaded)
          .mockResolvedValueOnce({ text: reply([]) });

        const result = await createAiService({ apiKey: 'test' }).findHeadshots(image);

        expect(result.model).toBe(HEADSHOTS_FALLBACK_MODEL);
        expect(models()).toEqual([HEADSHOTS_MODEL, HEADSHOTS_FALLBACK_MODEL]);
        for (const [params] of generateContent.mock.calls) {
          expect(params.config.httpOptions.timeout).toBeLessThan(60_000);
        }
      });

      it('also tries the fallback model when the first is at its usage limit', async () => {
        generateContent.mockReset();
        generateContent
          .mockRejectedValueOnce(
            new ApiError({ message: 'GenerateRequestsPerDayPerProjectPerModel', status: 429 }),
          )
          .mockResolvedValueOnce({ text: reply([]) });

        const result = await createAiService({ apiKey: 'test' }).findHeadshots(image);

        expect(result.model).toBe(HEADSHOTS_FALLBACK_MODEL);
        expect(models()).toEqual([HEADSHOTS_MODEL, HEADSHOTS_FALLBACK_MODEL]);
      });

      it('only tries the model set for the task', async () => {
        generateContent.mockReset();
        generateContent.mockRejectedValue(overloaded);
        const service = createAiService({ apiKey: 'test', models: { headshots: 'set-model' } });

        await expect(service.findHeadshots(image)).rejects.toThrow(AiUnavailableError);
        expect(models()).toEqual(['set-model']);
      });

      it('only tries a model that was chosen', async () => {
        generateContent.mockReset();
        generateContent.mockRejectedValue(overloaded);

        await expect(
          createAiService({ apiKey: 'test' }).findHeadshots(image, { model: 'chosen-model' }),
        ).rejects.toThrow(AiUnavailableError);
        expect(models()).toEqual(['chosen-model']);
        expect(generateContent.mock.calls[0][0].config.httpOptions).toBeUndefined();
      });
    });

    describe('when every model is unavailable', () => {
      const overloaded = new ApiError({ message: 'Overloaded', status: 503 });
      const limited = new ApiError({ message: 'GenerateRequestsPerMinute', status: 429 });
      const dailyLimited = new ApiError({ message: 'GenerateRequestsPerDay', status: 429 });
      const rejected = new ApiError({ message: 'API key not valid', status: 400 });
      const answer = { text: reply([]) };
      const [FIRST, SECOND] = [HEADSHOTS_MODEL, HEADSHOTS_FALLBACK_MODEL];
      const models = () => generateContent.mock.calls.map(([params]) => params.model);
      const service = createAiService({ apiKey: 'test', retryDelaysMs: [1, 1] });

      /** Answers each request in turn with one of these, failing with the errors */
      const respondWith = (...responses: (Error | { text: string })[]) => {
        generateContent.mockReset();
        for (const response of responses) {
          if (response instanceof Error) generateContent.mockRejectedValueOnce(response);
          else generateContent.mockResolvedValueOnce(response);
        }
      };

      afterEach(() => {
        vi.useRealTimers();
      });

      it('tries them all again', async () => {
        respondWith(overloaded, overloaded, overloaded, answer);

        const result = await service.findHeadshots(image);

        expect(result.model).toBe(SECOND);
        expect(models()).toEqual([FIRST, SECOND, FIRST, SECOND]);
      });

      it('gives up after three rounds', async () => {
        generateContent.mockReset();
        generateContent.mockRejectedValue(overloaded);

        await expect(service.findHeadshots(image)).rejects.toThrow(
          new AiUnavailableError('overloaded'),
        );
        expect(models()).toEqual([FIRST, SECOND, FIRST, SECOND, FIRST, SECOND]);
      });

      it.each([
        ['a timeout', new DOMException('This operation was aborted', 'AbortError')],
        ['a lost connection', new TypeError('fetch failed')],
      ])('counts %s as overloaded', async (_, error) => {
        respondWith(error, error, answer);

        await expect(service.findHeadshots(image)).resolves.toMatchObject({ model: FIRST });
      });

      it('doesn’t try a model at its usage limit again, only the overloaded one', async () => {
        respondWith(overloaded, limited, overloaded, answer);

        const result = await service.findHeadshots(image);

        expect(result.model).toBe(FIRST);
        expect(models()).toEqual([FIRST, SECOND, FIRST, FIRST]);
      });

      it('keeps trying an overloaded model when the first reaches its limit later', async () => {
        respondWith(overloaded, overloaded, limited, answer);

        const result = await service.findHeadshots(image);

        expect(result.model).toBe(SECOND);
        expect(models()).toEqual([FIRST, SECOND, FIRST, SECOND]);
      });

      it('tries only the second again when the first is at its limit from the start', async () => {
        respondWith(limited, overloaded, answer);

        const result = await service.findHeadshots(image);

        expect(result.model).toBe(SECOND);
        expect(models()).toEqual([FIRST, SECOND, SECOND]);
      });

      it.each([
        ['minuteLimit', [limited, dailyLimited]],
        ['minuteLimit', [dailyLimited, limited]],
        ['dayLimit', [dailyLimited, dailyLimited]],
        ['dayLimit', [dailyLimited, rejected]],
      ])('stops when no model is worth trying again, explaining the soonest: %s', async (reason, errors) => {
        respondWith(...errors);

        await expect(service.findHeadshots(image)).rejects.toMatchObject({ reason });
        expect(models()).toEqual([FIRST, SECOND]);
      });

      it('tries the other model but not again when they fail in another way', async () => {
        respondWith(rejected, rejected);

        await expect(service.findHeadshots(image)).rejects.toMatchObject({ reason: 'failed' });
        expect(models()).toEqual([FIRST, SECOND]);
      });

      it('doesn’t try again once there’s too little time for an answer', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        generateContent.mockReset();
        generateContent.mockImplementation(async ({ config }) => {
          vi.setSystemTime(Date.now() + config.httpOptions.timeout);
          throw new DOMException('This operation was aborted', 'AbortError');
        });

        await expect(service.findHeadshots(image)).rejects.toThrow(
          new AiUnavailableError('overloaded'),
        );
        expect(models()).toEqual([FIRST, SECOND]);
      });

      it('never tries the precise model again', async () => {
        generateContent.mockReset();
        generateContent.mockRejectedValue(overloaded);

        await expect(
          service.findHeadshots(image, { model: PRECISE_HEADSHOTS_MODEL }),
        ).rejects.toThrow(AiUnavailableError);
        expect(models()).toEqual([PRECISE_HEADSHOTS_MODEL]);
      });

      it('stops when cancelled during a request', async () => {
        const controller = new AbortController();
        generateContent.mockReset();
        generateContent.mockImplementation(async () => {
          controller.abort();
          throw new DOMException('This operation was aborted', 'AbortError');
        });

        await expect(
          service.findHeadshots(image, { signal: controller.signal }),
        ).rejects.toBe(controller.signal.reason);
        expect(models()).toEqual([FIRST]);
      });

      it('stops when cancelled while waiting to try again', async () => {
        const controller = new AbortController();
        respondWith(overloaded, overloaded, answer);
        const slow = createAiService({ apiKey: 'test', retryDelaysMs: [60_000] });

        const result = slow.findHeadshots(image, { signal: controller.signal });
        await vi.waitFor(() => expect(models()).toEqual([FIRST, SECOND]));
        controller.abort();

        await expect(result).rejects.toThrow('aborted');
        expect(models()).toEqual([FIRST, SECOND]);
      });
    });

    describe('logging', () => {
      const overloaded = new ApiError({ message: 'Overloaded', status: 503 });
      const photo = { data: new Uint8Array(2048), mimeType: 'image/jpeg' as const };
      const usage = { promptTokenCount: 1500, candidatesTokenCount: 900, thoughtsTokenCount: 100 };
      const answer = {
        text: reply([{ name: 'Ian Liberto', corners: upright(0, 0, 500, 500) }]),
        usageMetadata: usage,
      };
      const [FIRST, SECOND] = [HEADSHOTS_MODEL, HEADSHOTS_FALLBACK_MODEL];

      it('follows a request through switching models and trying again', async () => {
        const { logger, lines } = createTestLogger();
        generateContent.mockReset();
        generateContent
          .mockRejectedValueOnce(overloaded)
          .mockRejectedValueOnce(new DOMException('This operation was aborted', 'AbortError'))
          .mockResolvedValueOnce(answer);
        const service = createAiService({ apiKey: 'test', logger, retryDelaysMs: [1] });

        await service.findHeadshots(photo, { knownNames: ['Ian Liberto'] });

        expect(lines()).toEqual([
          'info: Started with a 2 KB photo and 1 known name',
          `warn: Try 1: ${FIRST} failed after 0.0s: overloaded (HTTP 503)`,
          `info: Switching to ${SECOND}`,
          `warn: Try 2: ${SECOND} failed after 0.0s: overloaded (timed out)`,
          `info: Waiting 0.001s, then trying ${FIRST} and ${SECOND} again`,
          `info: Try 3: ${FIRST} answered in 0.0s (tokens: 1500 in, 1000 out, of which 100 thinking)`,
          `info: Finished in 0.0s: 1 headshot from ${FIRST}`,
        ]);
      });

      it('never logs names', async () => {
        const { logger, lines } = createTestLogger();
        generateContent.mockReset();
        generateContent.mockResolvedValue(answer);

        await createAiService({ apiKey: 'test', logger }).findHeadshots(photo, {
          knownNames: ['Ian Liberto'],
        });

        expect(lines().join()).not.toContain('Liberto');
      });

      it('logs giving up as an error', async () => {
        const { logger, lines } = createTestLogger();
        generateContent.mockReset();
        generateContent.mockRejectedValue(overloaded);
        const service = createAiService({ apiKey: 'test', logger, retryDelaysMs: [] });

        await expect(service.findHeadshots(photo)).rejects.toThrow(AiUnavailableError);

        expect(lines().at(-1)).toBe('error: Gave up after 0.0s: overloaded');
      });

      it('logs an answer that can’t be read as an error', async () => {
        const { logger, lines } = createTestLogger();
        generateContent.mockReset();
        generateContent.mockResolvedValue({ text: 'Sorry' });

        await expect(
          createAiService({ apiKey: 'test', logger }).findHeadshots(photo),
        ).rejects.toThrow(AiResponseError);

        expect(lines().at(-1)).toBe('error: Failed after 0.0s');
      });

      it('doesn’t log a cancelled request as a failure', async () => {
        const { logger, lines } = createTestLogger();
        const controller = new AbortController();
        generateContent.mockReset();
        generateContent.mockImplementation(async () => {
          controller.abort();
          throw new DOMException('This operation was aborted', 'AbortError');
        });

        await expect(
          createAiService({ apiKey: 'test', logger }).findHeadshots(photo, {
            signal: controller.signal,
          }),
        ).rejects.toThrow();

        expect(lines()).toEqual([
          'info: Started with a 2 KB photo and 0 known names',
          `info: Try 1: ${FIRST} was cancelled after 0.0s`,
          'info: Cancelled after 0.0s, because the user left',
        ]);
      });

      it('says when an answer came from the local cache', async () => {
        const { logger, lines } = createTestLogger();
        const client = {
          generateContent: vi.fn().mockResolvedValue({ text: reply([]), cached: true }),
        };

        await createAiService({ client, logger }).findHeadshots(photo);

        expect(lines()).toContain(`info: Try 1: ${FIRST} answered from the local cache`);
      });
    });

    it('uses a client it is given, such as a cache, instead of Gemini', async () => {
      const client = {
        generateContent: vi.fn().mockResolvedValue({ text: reply([]) }),
      };
      const service = createAiService({ client });

      await service.findHeadshots(image, { model: 'test-model' });

      expect(client.generateContent).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'test-model' }),
      );
      expect(generateContent).not.toHaveBeenCalled();
    });

    it('throws an AiUnavailableError when there is no API key', async () => {
      const service = createAiService({});

      await expect(
        service.findHeadshots({ data: new Uint8Array(), mimeType: 'image/jpeg' }),
      ).rejects.toThrow(AiUnavailableError);
    });
  });

  describe('parseCastListResponse', () => {
    const castListReply = (roles: unknown[], skipped: string[] = []) =>
      JSON.stringify({ roles, skipped });

    it('keeps billing order, tidies the text, and drops rows without a name', () => {
      const result = parseCastListResponse(
        castListReply(
          [
            { role: ' Mother/Nurse  Lori', name: 'Anne\nTolpegin' },
            { role: 'Ensemble', name: ' ' },
            { role: 'Swing', name: 'Joe Verga' },
          ],
          ['Understudies ', ''],
        ),
      );

      expect(result).toEqual({
        roles: [
          { role: 'Mother/Nurse Lori', name: 'Anne Tolpegin' },
          { role: 'Swing', name: 'Joe Verga' },
        ],
        skipped: ['Understudies'],
      });
    });

    it('stores an accent the way keyboards type it, so names that look the same match', () => {
      const { roles } = parseCastListResponse(
        castListReply([{ role: 'Younger Allie', name: 'Chloe\u0308 Cheers' }]),
      );

      expect(roles[0].name).toBe('Chlo\u00eb Cheers');
    });

    it.each([
      ['no reply', undefined],
      ['the wrong shape', JSON.stringify({ roles: [{ role: 'Swing' }], skipped: [] })],
    ])('throws an AiResponseError for %s', (_, text) => {
      expect(() => parseCastListResponse(text)).toThrow(AiResponseError);
    });
  });

  describe('findCastList', () => {
    const image = { data: new Uint8Array(), mimeType: 'image/jpeg' as const };
    const emptyReply = { text: JSON.stringify({ roles: [], skipped: [] }) };
    const getPrompt = () => generateContent.mock.calls[0][0].contents[0].parts[1].text;

    it('tells the AI the known names, only when there are some', async () => {
      generateContent.mockReset();
      generateContent.mockResolvedValue(emptyReply);
      const service = createAiService({ apiKey: 'test' });

      await service.findCastList(image);
      expect(getPrompt()).not.toContain('already in the cast');

      generateContent.mockClear();
      await service.findCastList(image, { knownNames: ['Chloë Cheers', 'Al Carter, Jr.'] });
      expect(getPrompt()).toMatch(/already in the cast\..*: Chloë Cheers; Al Carter, Jr\.$/);
    });

    it('tries its own fallback model when the first is overloaded', async () => {
      generateContent.mockReset();
      generateContent
        .mockRejectedValueOnce(new ApiError({ message: 'Overloaded', status: 503 }))
        .mockResolvedValueOnce(emptyReply);

      const result = await createAiService({ apiKey: 'test' }).findCastList(image);

      expect(result.model).toBe(CAST_LIST_FALLBACK_MODEL);
      expect(generateContent.mock.calls.map(([params]) => params.model)).toEqual([
        CAST_LIST_MODEL,
        CAST_LIST_FALLBACK_MODEL,
      ]);
    });
  });

  describe('createGeminiClient', () => {
    const params = { model: 'test-model', contents: 'hi' };

    it('reports tokens as billed, counting thinking as output', async () => {
      generateContent.mockResolvedValue({
        text: '{}',
        usageMetadata: { promptTokenCount: 1465, candidatesTokenCount: 900, thoughtsTokenCount: 2100 },
      });

      const response = await createGeminiClient('test').generateContent(params);

      expect(response).toEqual({
        text: '{}',
        usage: { input: 1465, output: 3000, thinking: 2100 },
      });
    });

    it('leaves out usage when Gemini sends none', async () => {
      generateContent.mockResolvedValue({ text: '{}' });

      expect(await createGeminiClient('test').generateContent(params)).toEqual({ text: '{}' });
    });
  });
});
