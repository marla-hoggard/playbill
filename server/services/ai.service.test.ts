import { describe, it, expect, vi } from 'vitest';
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
      [
        'Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier',
        'The AI’s daily limit has been reached. Please try again tomorrow.',
      ],
      [
        'Quota exceeded: GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
        'The AI is busy. Please wait a minute and try again.',
      ],
    ])('explains a rate limit: %s', async (message, expected) => {
      generateContent.mockRejectedValue(new ApiError({ message, status: 429 }));
      const service = createAiService({ apiKey: 'test' });

      await expect(service.findHeadshots(image)).rejects.toThrow(
        new AiUnavailableError(expected, { reason: 'limited' }),
      );
    });

    it('throws an AiUnavailableError when the request fails', async () => {
      generateContent.mockRejectedValue(new ApiError({ message: 'Overloaded', status: 503 }));
      const service = createAiService({ apiKey: 'test' });

      await expect(service.findHeadshots(image)).rejects.toThrow(AiUnavailableError);
    });

    describe('when the first model is overloaded', () => {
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

      it('doesn’t try another model for a usage limit', async () => {
        generateContent.mockReset();
        generateContent.mockRejectedValue(
          new ApiError({ message: 'GenerateRequestsPerDayPerProjectPerModel', status: 429 }),
        );

        await expect(createAiService({ apiKey: 'test' }).findHeadshots(image)).rejects.toThrow(
          AiUnavailableError,
        );
        expect(models()).toEqual([HEADSHOTS_MODEL]);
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
