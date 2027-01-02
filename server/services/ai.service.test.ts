import { beforeEach, describe, it, expect, vi, afterEach } from 'vitest';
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
  BIOS_FALLBACK_MODEL,
  BIOS_MODEL,
  CAST_LIST_FALLBACK_MODEL,
  CAST_LIST_MODEL,
  completeBioOpening,
  createAiService,
  createGeminiClient,
  HEADSHOTS_FALLBACK_MODEL,
  HEADSHOTS_MODEL,
  parseBiosResponse,
  parseCastListResponse,
  removeBioHeader,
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
      const headshots = parseHeadshotsResponse(reply([{ name: 'Jackie Burns', corners: TILTED }]));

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
      ])(
        'stops when no model is worth trying again, explaining the soonest: %s',
        async (reason, errors) => {
          respondWith(...errors);

          await expect(service.findHeadshots(image)).rejects.toMatchObject({ reason });
          expect(models()).toEqual([FIRST, SECOND]);
        },
      );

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

        await expect(service.findHeadshots(image, { signal: controller.signal })).rejects.toBe(
          controller.signal.reason,
        );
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

    describe('when Gemini blocks its own answer', () => {
      const blocked = { candidates: [{ finishReason: 'RECITATION' }] };
      const overloaded = new ApiError({ message: 'Overloaded', status: 503 });
      const photo = { data: new Uint8Array(1), mimeType: 'image/jpeg' as const };
      const service = createAiService({ apiKey: 'test', retryDelaysMs: [1] });

      beforeEach(() => {
        generateContent.mockReset();
      });

      it.each([
        ['every model is blocked', () => generateContent.mockResolvedValue(blocked)],
        [
          'another model’s reply can’t be read',
          () => generateContent.mockResolvedValueOnce({ text: 'Sorry' }).mockResolvedValue(blocked),
        ],
        [
          'another model stays overloaded',
          () => generateContent.mockResolvedValueOnce(blocked).mockRejectedValue(overloaded),
        ],
      ])('says so when %s', async (_, respond) => {
        respond();

        await expect(service.findHeadshots(photo)).rejects.toMatchObject({
          blockedBy: 'RECITATION',
          message: expect.stringContaining('too close to something already published'),
        });
      });

      it('suggests fewer pages when the answer was too long', async () => {
        generateContent.mockResolvedValue({
          text: '{"headshots": [',
          candidates: [{ finishReason: 'MAX_TOKENS' }],
        });

        await expect(service.findHeadshots(photo)).rejects.toThrow('fewer pages');
      });

      it('keeps the usual message for a reply that finished but can’t be read', async () => {
        generateContent.mockResolvedValue({
          text: 'Sorry',
          candidates: [{ finishReason: 'STOP' }],
        });

        await expect(service.findHeadshots(photo)).rejects.toThrow('something unexpected');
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

      it('logs why each reply couldn’t be read, without its text, then gives up', async () => {
        const { logger, lines } = createTestLogger();
        generateContent.mockReset();
        generateContent
          .mockResolvedValueOnce({
            candidates: [{ finishReason: 'RECITATION' }],
            usageMetadata: { promptTokenCount: 1500 },
          })
          .mockResolvedValueOnce({ text: 'Sorry' });

        await expect(
          createAiService({ apiKey: 'test', logger }).findHeadshots(photo),
        ).rejects.toThrow(AiResponseError);

        expect(lines()).toEqual([
          'info: Started with a 2 KB photo and 0 known names',
          `warn: Try 1: ${FIRST} failed after 0.0s: empty reply (stop reason: RECITATION, tokens: 1500 in, 0 out, of which 0 thinking)`,
          `info: Switching to ${SECOND}`,
          `warn: Try 2: ${SECOND} failed after 0.0s: invalid JSON (5 characters, stop reason: none given)`,
          'error: Gave up after 0.0s: blocked (RECITATION)',
        ]);
      });

      it('logs which fields didn’t match when the JSON has the wrong shape, up to a limit', async () => {
        const { logger, lines } = createTestLogger();
        const text = JSON.stringify({
          bios: Array.from({ length: 7 }, () => ({
            name: 'Ian Liberto',
            firstName: 'Ian',
            role: null,
            bio: '',
          })),
        });
        generateContent.mockReset();
        generateContent.mockResolvedValue({ text, candidates: [{ finishReason: 'STOP' }] });

        await expect(
          createAiService({ apiKey: 'test', logger }).findBios([photo], { model: 'chosen-model' }),
        ).rejects.toThrow(AiResponseError);

        const issues = [0, 1, 2, 3, 4].map(
          (i) => `bios.${i}.role: Invalid input: expected string, received null`,
        );
        expect(lines()[1]).toBe(
          `warn: Try 1: chosen-model failed after 0.0s: wrong shape: ${issues.join('; ')}; and 2 more (${text.length} characters, stop reason: STOP)`,
        );
        expect(lines().join()).not.toContain('Liberto');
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

    it.each([
      ['saves an answer it could read', reply([]), 1],
      ['doesn’t save an empty answer', undefined, 0],
      ['doesn’t save invalid JSON', '{"headshots": [', 0],
      ['doesn’t save JSON with the wrong shape', JSON.stringify({ headshots: [{ name: 1 }] }), 0],
    ])('%s', async (_, text, saves) => {
      const save = vi.fn();
      const client = { generateContent: vi.fn().mockResolvedValue({ text, save }) };

      await createAiService({ client })
        .findHeadshots(image, { model: 'test-model' })
        .catch((error) => expect(error).toBeInstanceOf(AiResponseError));

      expect(save).toHaveBeenCalledTimes(saves);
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

  describe('completeBioOpening', () => {
    it.each([
      ['is a proud Korean-American', 'Claire is a proud Korean-American'],
      ['has been in show business', 'Claire has been in show business'],
      ['. is thrilled to reprise', 'Claire is thrilled to reprise'],
      [', a native of Nashville, is thrilled', 'Claire, a native of Nashville, is thrilled'],
      ['éblouie by the chance', 'Claire éblouie by the chance'],
    ])('begins text that carries on the header with the first name: "%s"', (text, expected) => {
      expect(completeBioOpening(text, 'Claire')).toBe(expected);
    });

    it.each([
      ['Broadway (OBC): *Maybe Happy Ending*', 'Broadway (OBC): *Maybe Happy Ending*'],
      ['. Broadway (OBC): *Maybe Happy Ending*', 'Broadway (OBC): *Maybe Happy Ending*'],
      ['Jazzed to be here!', 'Jazzed to be here!'],
      ['*Matilda* (OBC)', '*Matilda* (OBC)'],
      ['“Thanks to Auty!”', '“Thanks to Auty!”'],
    ])('keeps text that stands on its own as it is: "%s"', (text, expected) => {
      expect(completeBioOpening(text, 'Claire')).toBe(expected);
    });

    it('keeps the text as it is without a first name', () => {
      expect(completeBioOpening('is thrilled', ' ')).toBe('is thrilled');
    });
  });

  describe('removeBioHeader', () => {
    it.each([
      ['CLAIRE KWON (Claire) is a proud', 'Claire Kwon', 'Claire', ' is a proud'],
      ['STEVEN HUYNH (Oliver). Broadway', 'Steven Huynh', 'Oliver', '. Broadway'],
      ['KWABENA BAWUAH (u/s Compay), a native', 'Kwabena Bawuah', 'u/s Compay', ', a native'],
      [
        'DESTINEE JIMENEZ (she/her) (Ensemble). Miami-born',
        'Destinee Jimenez',
        'Ensemble',
        '. Miami-born',
      ],
      ['LOUIS WILLIAMS JR. (Ensemble) STL native', 'Louis Williams Jr', 'Ensemble', ' STL native'],
      ['TAKIA “TIKI” HOPSON (Ensemble) is an', 'Takia “Tiki” Hopson', 'Ensemble', ' is an'],
      ['CHLOË CHEERS *Younger Allie*. NYC native', 'Chloë Cheers', 'Younger Allie', '. NYC native'],
      ['HOLIDAY is absolutely ecstatic', 'Holiday', '', ' is absolutely ecstatic'],
    ])('takes the header off "%s"', (text, name, role, expected) => {
      expect(removeBioHeader(text, name, role)).toBe(expected);
    });

    it('keeps text that doesn’t start with the name, such as one copied without its header', () => {
      expect(removeBioHeader('is a proud Korean-American', 'Claire Kwon', 'Claire')).toBe(
        'is a proud Korean-American',
      );
      expect(removeBioHeader('CLAIRE KWONG (Claire) is', 'Claire Kwon', 'Claire')).toBe(
        'CLAIRE KWONG (Claire) is',
      );
    });
  });

  describe('parseBiosResponse', () => {
    const biosReply = (bios: unknown[]) => JSON.stringify({ bios });

    it('keeps reading order, tidies the text, and drops bios without a name or text', () => {
      const result = parseBiosResponse(
        biosReply([
          {
            name: 'Takia “ Tiki” Hopson',
            firstName: 'Tiki',
            role: '(Ensemble)',
            bio: 'TAKIA “TIKI” HOPSON (Ensemble) is an  Atlanta native.\n\n Broadway: *Hell’s Kitchen*. @tikihopson.  ',
          },
          { name: ' ', firstName: '', role: '', bio: 'No name' },
          { name: 'Joe Verga', firstName: 'Joe', role: 'Swing', bio: ' ' },
          {
            name: 'Ingrid Michaelson',
            firstName: 'Ingrid',
            role: 'Music and Lyrics',
            bio: 'An accomplished singer',
          },
        ]),
      );

      expect(result).toEqual({
        bios: [
          {
            name: 'Takia “Tiki” Hopson',
            role: 'Ensemble',
            bio: 'Tiki is an Atlanta native.\nBroadway: *Hell’s Kitchen*. @tikihopson.',
          },
          { name: 'Ingrid Michaelson', role: 'Music and Lyrics', bio: 'An accomplished singer' },
        ],
      });
    });

    it('uses the first word of the name when the AI gives no first name', () => {
      const { bios } = parseBiosResponse(
        biosReply([{ name: 'Kyle Mangold', firstName: '', role: '', bio: 'is over the moon' }]),
      );

      expect(bios[0].bio).toBe('Kyle is over the moon');
    });

    it('stores an accent the way keyboards type it, so names that look the same match', () => {
      const { bios } = parseBiosResponse(
        biosReply([
          {
            name: 'Chloe\u0308 Cheers',
            firstName: 'Chloe\u0308',
            role: '',
            bio: 'is a NYC native',
          },
        ]),
      );

      expect(bios[0]).toMatchObject({
        name: 'Chlo\u00eb Cheers',
        bio: 'Chlo\u00eb is a NYC native',
      });
    });

    it.each([
      ['no reply', undefined],
      ['the wrong shape', JSON.stringify({ bios: [{ name: 'Joe Verga' }] })],
    ])('throws an AiResponseError for %s', (_, text) => {
      expect(() => parseBiosResponse(text)).toThrow(AiResponseError);
    });
  });

  describe('findBios', () => {
    const page = (byte: number) => ({
      data: new Uint8Array([byte]),
      mimeType: 'image/jpeg' as const,
    });
    const emptyReply = { text: JSON.stringify({ bios: [] }) };
    const getParts = () => generateContent.mock.calls[0][0].contents[0].parts;

    it('sends every photo in order, then the prompt, with the known names', async () => {
      generateContent.mockReset();
      generateContent.mockResolvedValue(emptyReply);

      await createAiService({ apiKey: 'test' }).findBios([page(1), page(2)], {
        knownNames: ['Chloë Cheers', 'Al Carter, Jr.'],
      });

      const parts = getParts();
      expect(
        parts.slice(0, 2).map((part: { inlineData: { data: string } }) => part.inlineData.data),
      ).toEqual([Buffer.from([1]).toString('base64'), Buffer.from([2]).toString('base64')]);
      expect(parts[2].text).toMatch(/already in the cast: Chloë Cheers; Al Carter, Jr\./);
    });

    it('logs how many photos there are and their size, but no names', async () => {
      generateContent.mockReset();
      generateContent.mockResolvedValue({
        text: JSON.stringify({
          bios: [
            { name: 'Chloë Cheers', firstName: 'Chloë', role: 'Younger Allie', bio: 'NYC native.' },
          ],
        }),
      });
      const { logger, lines } = createTestLogger();
      const kilobyte = { data: new Uint8Array(1024), mimeType: 'image/jpeg' as const };

      await createAiService({ apiKey: 'test', logger }).findBios([kilobyte, kilobyte], {
        knownNames: ['Chloë Cheers'],
      });

      expect(lines()).toEqual([
        'info: Started with 2 photos (2 KB in all) and 1 known name',
        `info: Try 1: ${BIOS_MODEL} answered in 0.0s`,
        `info: Finished in 0.0s: 1 bio from ${BIOS_MODEL}`,
      ]);
    });

    describe('when the main model is unavailable', () => {
      const overloaded = new ApiError({ message: 'Overloaded', status: 503 });
      const dailyLimited = new ApiError({ message: 'GenerateRequestsPerDay', status: 429 });
      const limited = new ApiError({ message: 'GenerateRequestsPerMinute', status: 429 });
      const models = () => generateContent.mock.calls.map(([params]) => params.model);
      const timeouts = () =>
        generateContent.mock.calls.map(([params]) => params.config.httpOptions?.timeout);
      const service = createAiService({ apiKey: 'test', retryDelaysMs: [1, 1] });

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

      it('tries the main model again while it’s overloaded, before the backup', async () => {
        respondWith(overloaded, emptyReply);

        const result = await service.findBios([page(1)]);

        expect(models()).toEqual([BIOS_MODEL, BIOS_MODEL]);
        expect(result).toMatchObject({ model: BIOS_MODEL, isBackupModel: false });
      });

      it('uses the backup only in the last round, after the main model on each', async () => {
        respondWith(overloaded, overloaded, overloaded, emptyReply);

        const result = await service.findBios([page(1)]);

        expect(models()).toEqual([BIOS_MODEL, BIOS_MODEL, BIOS_MODEL, BIOS_FALLBACK_MODEL]);
        expect(result).toMatchObject({ model: BIOS_FALLBACK_MODEL, isBackupModel: true });
      });

      it.each([
        ['its daily limit', dailyLimited],
        ['its per-minute limit', limited],
        [
          'a failure trying again won’t fix',
          new ApiError({ message: 'API key not valid', status: 400 }),
        ],
      ])('switches to the backup right away at %s', async (_, error) => {
        respondWith(error, emptyReply);

        const result = await service.findBios([page(1)]);

        expect(models()).toEqual([BIOS_MODEL, BIOS_FALLBACK_MODEL]);
        expect(result.isBackupModel).toBe(true);
      });

      it.each([
        ['is empty', undefined],
        ['is cut off', '{"bios": [{"name": "Jo'],
      ])('switches to the backup right away when the reply %s', async (_, text) => {
        generateContent.mockReset();
        generateContent.mockResolvedValueOnce({ text }).mockResolvedValueOnce(emptyReply);

        const result = await service.findBios([page(1)]);

        expect(models()).toEqual([BIOS_MODEL, BIOS_FALLBACK_MODEL]);
        expect(result).toMatchObject({ model: BIOS_FALLBACK_MODEL, isBackupModel: true });
      });

      it('suggests trying again when a reply was empty and the backup is at its limit', async () => {
        generateContent.mockReset();
        generateContent.mockResolvedValueOnce({}).mockRejectedValueOnce(dailyLimited);

        await expect(service.findBios([page(1)])).rejects.toThrow(AiResponseError);
        expect(models()).toEqual([BIOS_MODEL, BIOS_FALLBACK_MODEL]);
      });

      it('keeps trying the backup when the main model reaches its limit later', async () => {
        respondWith(overloaded, dailyLimited, overloaded, emptyReply);

        await service.findBios([page(1)]);

        expect(models()).toEqual([
          BIOS_MODEL,
          BIOS_MODEL,
          BIOS_FALLBACK_MODEL,
          BIOS_FALLBACK_MODEL,
        ]);
      });

      it('cuts each try of the main model short, to leave time for the backup', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        generateContent.mockReset();
        generateContent.mockImplementation(async ({ config }) => {
          vi.setSystemTime(Date.now() + config.httpOptions.timeout);
          throw new DOMException('This operation was aborted', 'AbortError');
        });

        await expect(service.findBios([page(1)])).rejects.toThrow(
          new AiUnavailableError('overloaded'),
        );

        // 100s in all: 45s, then 25s leaving 30s, then too little for the main model, so the backup
        expect(models()).toEqual([BIOS_MODEL, BIOS_MODEL, BIOS_FALLBACK_MODEL]);
        expect(timeouts()).toEqual([45_000, 25_000, 30_000]);
      });

      it('isn’t a backup when the model was chosen', async () => {
        respondWith(emptyReply);

        const result = await service.findBios([page(1)], { model: BIOS_FALLBACK_MODEL });

        expect(result).toMatchObject({ model: BIOS_FALLBACK_MODEL, isBackupModel: false });
      });
    });
  });

  describe('createGeminiClient', () => {
    const params = { model: 'test-model', contents: 'hi' };

    it('reports tokens as billed, counting thinking as output', async () => {
      generateContent.mockResolvedValue({
        text: '{}',
        usageMetadata: {
          promptTokenCount: 1465,
          candidatesTokenCount: 900,
          thoughtsTokenCount: 2100,
        },
      });

      const response = await createGeminiClient('test').generateContent(params);

      expect(response).toEqual({
        text: '{}',
        usage: { input: 1465, output: 3000, thinking: 2100 },
      });
    });

    it.each([
      ['it stopped', { candidates: [{ finishReason: 'RECITATION' }] }, 'RECITATION'],
      [
        'it blocked the request',
        { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } },
        'PROHIBITED_CONTENT',
      ],
    ])('reports why %s', async (_, response, stopReason) => {
      generateContent.mockResolvedValue(response);

      expect(await createGeminiClient('test').generateContent(params)).toEqual({ stopReason });
    });

    it('leaves out usage when Gemini sends none', async () => {
      generateContent.mockResolvedValue({ text: '{}' });

      expect(await createGeminiClient('test').generateContent(params)).toEqual({ text: '{}' });
    });
  });
});
