// Must be the first import: reads GEMINI_API_KEY from .env
import 'dotenv/config';
import { readdir, readFile } from 'fs/promises';
import path from 'path';
import { parseArgs } from 'util';
import sharp from 'sharp';
import { z } from 'zod';
import { MAX_EDGE_PX } from '@/lib/resize-image';
import { CAST_LIST_MODEL, createAiService } from '@/server/services/ai.service';
import { type FoundRole, ZFoundRole } from '@/types/ai';
import { createEvalClient, EVAL_LOGGER, mimeTypeOf } from './strategies';

/**
 * Dev-only: reads real cast list photos as the app does, and lists every row that differs from the
 * checked answer. The photos and answers stay out of git.
 *
 * Run with: pnpm ai:eval:cast [--model gemini-a,gemini-b] [--known-names] [--max-edge 2000] [--fresh]
 * --known-names tells the AI the cast's names, as when the headshots were imported first.
 * --max-edge sets the longest side of the photo sent, which is the app's by default.
 *
 * Each photo in tests/fixtures/images/cast-lists needs an answer in
 * tests/fixtures/ai-outputs/cast-lists with the same name, in the AI's own format:
 * { "roles": [{ "role", "name" }] }.
 *
 * Answers from the AI are saved and reused, as in `pnpm ai:eval`. Use --fresh to ask again.
 */

const PHOTOS_DIR = path.join('tests', 'fixtures', 'images', 'cast-lists');
const ANSWERS_DIR = path.join('tests', 'fixtures', 'ai-outputs', 'cast-lists');

const ZAnswer = z.object({ roles: z.array(ZFoundRole) });

const describeRow = ({ role, name }: FoundRole) => `${role}: ${name}`;

/** The rows in `rows` that aren't in `others`, counting repeats */
function getUnmatched(rows: string[], others: string[]): string[] {
  const remaining = [...others];
  return rows.filter((row) => {
    const index = remaining.indexOf(row);
    if (index >= 0) remaining.splice(index, 1);
    return index < 0;
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: 'string', default: CAST_LIST_MODEL },
      'known-names': { type: 'boolean', default: false },
      'max-edge': { type: 'string', default: String(MAX_EDGE_PX) },
      fresh: { type: 'boolean', default: false },
    },
  });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing');
  const service = createAiService({
    client: createEvalClient(apiKey, !values.fresh),
    logger: EVAL_LOGGER,
  });
  const maxEdge = Number(values['max-edge']);
  const photos = (await readdir(PHOTOS_DIR)).filter((file) => mimeTypeOf(file)).sort();

  for (const model of values.model.split(',').map((name) => name.trim())) {
    console.log(`\n${model}, ${maxEdge}px${values['known-names'] ? ', with known names' : ''}`);
    // One at a time, to stay under the free tier's requests-per-minute limit
    for (const photo of photos) {
      const answerFile = path.join(ANSWERS_DIR, `${path.parse(photo).name}.json`);
      const answer = ZAnswer.parse(JSON.parse(await readFile(answerFile, 'utf8')));
      const data = await sharp(path.join(PHOTOS_DIR, photo))
        .rotate()
        .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      try {
        const started = Date.now();
        const { roles } = await service.findCastList(
          { data, mimeType: 'image/jpeg' },
          {
            model,
            knownNames: values['known-names']
              ? [...new Set(answer.roles.map(({ name }) => name))]
              : [],
          },
        );
        const expected = answer.roles.map(describeRow);
        const found = roles.map(describeRow);
        const missing = getUnmatched(expected, found);
        const extra = getUnmatched(found, expected);
        const isReordered =
          !missing.length && !extra.length && expected.some((row, i) => row !== found[i]);
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        console.log(
          `  ${photo}: ${expected.length - missing.length}/${expected.length} rows right, ${seconds}s${isReordered ? ', but in a different order' : ''}`,
        );
        missing.forEach((row) => console.log(`    - ${row}`));
        extra.forEach((row) => console.log(`    + ${row}`));
      } catch (error) {
        console.log(`  ${photo}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
