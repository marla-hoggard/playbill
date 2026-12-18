import { readFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { type Part, PartMediaResolutionLevel } from '@google/genai';
import { z } from 'zod';
import { createCachingAiClient } from '@/server/services/ai-cache';
import { type AiClient, createAiService, createGeminiClient } from '@/server/services/ai.service';
import type { AiImageType, FoundHeadshot } from '@/types/ai';
import { HEADSHOT_PHOTOS_DIR } from '../label-headshots/labels';

/**
 * Ways of finding each headshot's four corners on a photo of a playbill page, to compare with
 * `pnpm ai:eval`. `corners` is what the app does; the others are experiments until one wins.
 *
 * - corners: one request for the four corners of every headshot, following the tilt
 * - corners-high / corners-ultra: the same, with the photo sent at more detail
 * - zoom: `corners` first, then asks again within a close-up of each headshot
 */
export const STRATEGIES = ['corners', 'corners-high', 'corners-ultra', 'zoom'] as const;
export type Strategy = (typeof STRATEGIES)[number];

/** Saved answers, so running the same request again doesn't use up the free tier's daily limit */
export const AI_CACHE_DIR = path.join(path.dirname(HEADSHOT_PHOTOS_DIR), 'ai-cache');

const MIME_TYPES: Record<string, AiImageType> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
export const mimeTypeOf = (file: string): AiImageType | undefined =>
  MIME_TYPES[path.extname(file).toLowerCase()];

/** A Gemini client that saves its answers, unless `cache` is false */
export function createEvalClient(apiKey: string, cache = true): AiClient {
  const client = createGeminiClient(apiKey);
  return cache ? createCachingAiClient(client, AI_CACHE_DIR) : client;
}

const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

/** How much page to include around each headshot in a close-up, as a fraction of its size */
const ZOOM_PADDING = 0.2;
/** Longest side of each close-up sent to the AI */
const ZOOM_MAX_EDGE = 768;
/** Close-ups per request: fewer requests, but each answer covers more pictures */
const ZOOM_BATCH = 8;

const ZOOM_PROMPT = (count: number) => `Each of the ${count} images above is a close-up from a photo of a playbill page, taken at an angle. Each close-up is centered on one printed headshot picture; parts of neighboring pictures or captions may show at its edges.
For each image, in the same order, return the four corners of the central picture: top-left, top-right, bottom-right, bottom-left, each as [y, x] on a 0-1000 scale of that image. Place each corner exactly on the picture's actual corner, where the printed photo meets the page, following any tilt. Leave out the caption.`;

const ZZoomReply = (count: number) =>
  z.object({
    pictures: z
      .array(z.object({ corners: z.array(z.tuple([z.number(), z.number()])).length(4) }))
      .length(count),
  });

async function findZoomedCorners(
  client: AiClient,
  model: string,
  photoPath: string,
  first: FoundHeadshot[],
): Promise<FoundHeadshot[]> {
  const { width: W, height: H } = await sharp(photoPath).metadata();

  const crops = first.map(({ corners }) => {
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const padX = (Math.max(...xs) - Math.min(...xs)) * ZOOM_PADDING;
    const padY = (Math.max(...ys) - Math.min(...ys)) * ZOOM_PADDING;
    const left = Math.max(0, Math.floor((Math.min(...xs) - padX) * W));
    const top = Math.max(0, Math.floor((Math.min(...ys) - padY) * H));
    const right = Math.min(W, Math.ceil((Math.max(...xs) + padX) * W));
    const bottom = Math.min(H, Math.ceil((Math.max(...ys) + padY) * H));
    return { left, top, width: right - left, height: bottom - top };
  });

  const results: FoundHeadshot['corners'][] = [];
  for (let start = 0; start < crops.length; start += ZOOM_BATCH) {
    const batch = crops.slice(start, start + ZOOM_BATCH);
    const images = await Promise.all(
      batch.map((crop) =>
        sharp(photoPath)
          .extract(crop)
          .resize({
            width: ZOOM_MAX_EDGE,
            height: ZOOM_MAX_EDGE,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .jpeg({ quality: 90 })
          .toBuffer(),
      ),
    );
    const parts: Part[] = images.flatMap((image, i) => [
      { text: `Image ${i + 1}:` },
      { inlineData: { data: image.toString('base64'), mimeType: 'image/jpeg' } },
    ]);
    parts.push({ text: ZOOM_PROMPT(batch.length) });
    const response = await client.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            pictures: {
              type: 'array',
              minItems: batch.length,
              maxItems: batch.length,
              items: {
                type: 'object',
                properties: {
                  corners: {
                    type: 'array',
                    minItems: 4,
                    maxItems: 4,
                    items: {
                      type: 'array',
                      minItems: 2,
                      maxItems: 2,
                      items: { type: 'integer' },
                    },
                  },
                },
                required: ['corners'],
              },
            },
          },
          required: ['pictures'],
        },
      },
    });
    const reply = ZZoomReply(batch.length).parse(JSON.parse(response.text ?? ''));
    reply.pictures.forEach(({ corners }, i) => {
      const crop = batch[i];
      const [tl, tr, br, bl] = corners.map(([y, x]) => ({
        x: clamp01((crop.left + clamp01(x / 1000) * crop.width) / W),
        y: clamp01((crop.top + clamp01(y / 1000) * crop.height) / H),
      }));
      results.push([tl, tr, br, bl]);
    });
  }

  return first.map(({ name }, i) => ({ name, corners: results[i] }));
}

export async function runStrategy(
  strategy: Strategy,
  { client, model, photoPath }: { client: AiClient; model: string; photoPath: string },
): Promise<FoundHeadshot[]> {
  const mimeType = mimeTypeOf(photoPath);
  if (!mimeType) throw new Error(`Unsupported photo: ${photoPath}`);
  const service = createAiService({ client });
  const image = { data: await readFile(photoPath), mimeType };
  const find = async (mediaResolution?: PartMediaResolutionLevel) =>
    (await service.findHeadshots(image, { model, mediaResolution })).headshots;

  switch (strategy) {
    case 'corners':
      return find();
    case 'corners-high':
      return find(PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH);
    case 'corners-ultra':
      return find(PartMediaResolutionLevel.MEDIA_RESOLUTION_ULTRA_HIGH);
    case 'zoom':
      return findZoomedCorners(client, model, photoPath, await find());
  }
}
