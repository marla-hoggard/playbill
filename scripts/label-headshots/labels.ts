import { existsSync } from 'fs';
import { readFile, writeFile } from 'fs/promises';
import { z } from 'zod';

/** Real headshot pages, with the correct answer for each saved next to it. Kept out of git. */
export const HEADSHOT_PHOTOS_DIR = 'tests/fixtures/images/headshots';

export const ZPoint = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type Point = z.infer<typeof ZPoint>;

/** Top left, top right, bottom right, bottom left: the same order as CropShape */
export const ZCorners = z.tuple([ZPoint, ZPoint, ZPoint, ZPoint]);
export type Corners = z.infer<typeof ZCorners>;

/** The correct answer for one photo. Points are fractions of the photo's width and height. */
export const ZLabels = z.object({
  /** False until a person has checked the AI's first guess */
  reviewed: z.boolean(),
  /** Which model made the first guess, if any */
  seededBy: z.string().optional(),
  /** In reading order */
  headshots: z.array(z.object({ name: z.string(), corners: ZCorners })),
});
export type Labels = z.infer<typeof ZLabels>;

export const labelsPath = (photoPath: string) => `${photoPath}.labels.json`;

export async function readLabels(photoPath: string): Promise<Labels | null> {
  if (!existsSync(labelsPath(photoPath))) return null;
  return ZLabels.parse(JSON.parse(await readFile(labelsPath(photoPath), 'utf8')));
}

export async function writeLabels(photoPath: string, labels: Labels): Promise<void> {
  await writeFile(labelsPath(photoPath), `${JSON.stringify(labels, null, 2)}\n`);
}
