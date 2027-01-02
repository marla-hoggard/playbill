// Must be the first import: reads GEMINI_API_KEY from .env
import 'dotenv/config';
import { readdir, readFile } from 'fs/promises';
import path from 'path';
import { parseArgs } from 'util';
import { PartMediaResolutionLevel, ThinkingLevel } from '@google/genai';
import sharp from 'sharp';
import { z } from 'zod';
import { findByName } from '@/lib/match-names';
import { MAX_EDGE_PX } from '@/lib/resize-image';
import {
  type AiClient,
  type AiUsage,
  BIOS_MODEL,
  BIOS_THINKING_LEVEL,
  createAiService,
} from '@/server/services/ai.service';
import { type FoundBio, ZFoundBio } from '@/types/ai';
import { createEvalClient, EVAL_LOGGER, mimeTypeOf } from './strategies';

/**
 * Dev-only: reads real photos of bio pages as the app does, and shows how each bio differs from the
 * checked answer, git word-diff style: [-expected-] {+read+}. The photos and answers stay out of git.
 *
 * Run with: pnpm ai:eval:bios [--model a,b] [--thinking low,medium] [--resolution default,ultra]
 *   [--max-edge 2000] [--only "The Notebook"] [--fresh]
 * Each comma-separated list is compared in every combination, and each defaults to what the app
 * uses. --only runs the cases whose name contains the text.
 *
 * Each answer is tests/fixtures/ai-outputs/bios/<Show> official.json, in the AI's own format:
 * { "bios": [{ "name", "role", "bio" }], "skipped": [{ "name", "role" }] }, with the bios of the
 * cast only. The AI is told the names in "bios" as the known cast names.
 *
 * Its photos are in tests/fixtures/images/bios: "<Show>.jpg" for the whole spread, or
 * "<Show> - page 1.jpg", "<Show> - page 2.jpg"… for the same pages photographed one at a time,
 * which is run as a case of its own. Any other "<Show> - <name>.jpg", such as an insert, is a page
 * added to the end of every case of that show.
 *
 * Answers from the AI are saved and reused, as in `pnpm ai:eval`. Use --fresh to ask again.
 */

const PHOTOS_DIR = path.join('tests', 'fixtures', 'images', 'bios');
const ANSWERS_DIR = path.join('tests', 'fixtures', 'ai-outputs', 'bios');
const ANSWER_SUFFIX = ' official.json';

const ZAnswer = z.object({
  bios: z.array(ZFoundBio),
  skipped: z.array(z.object({ name: z.string(), role: z.string().optional() })).default([]),
});
type Answer = z.infer<typeof ZAnswer>;

const THINKING_LEVELS: Record<string, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};
const RESOLUTIONS: Record<string, PartMediaResolutionLevel | undefined> = {
  /** Whatever the app uses */
  app: undefined,
  /** The model's own default */
  default: PartMediaResolutionLevel.MEDIA_RESOLUTION_UNSPECIFIED,
  low: PartMediaResolutionLevel.MEDIA_RESOLUTION_LOW,
  medium: PartMediaResolutionLevel.MEDIA_RESOLUTION_MEDIUM,
  high: PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH,
  ultra: PartMediaResolutionLevel.MEDIA_RESOLUTION_ULTRA_HIGH,
};

interface EvalCase {
  name: string;
  photos: string[];
  answer: Answer;
}

/** Each show's cases, from the photos that share its answer's name */
async function findCases(only: string | undefined): Promise<EvalCase[]> {
  const answerFiles = (await readdir(ANSWERS_DIR)).filter((file) => file.endsWith(ANSWER_SUFFIX));
  const photos = (await readdir(PHOTOS_DIR)).filter((file) => mimeTypeOf(file));
  const cases: EvalCase[] = [];

  for (const answerFile of answerFiles.sort()) {
    const show = answerFile.slice(0, -ANSWER_SUFFIX.length);
    const answer = ZAnswer.parse(
      JSON.parse(await readFile(path.join(ANSWERS_DIR, answerFile), 'utf8')),
    );
    const whole = photos.filter((file) => path.parse(file).name === show);
    const parts = photos
      .filter((file) => path.parse(file).name.startsWith(`${show} - `))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const pages = parts.filter((file) => / - page \d+$/i.test(path.parse(file).name));
    const extras = parts.filter((file) => !pages.includes(file));
    const extraLabel = extras.length
      ? ` + ${extras.map((file) => path.parse(file).name.slice(show.length + 3)).join(', ')}`
      : '';

    if (whole.length)
      cases.push({ name: `${show}${extraLabel}`, photos: [...whole, ...extras], answer });
    if (pages.length) {
      cases.push({
        name: `${show} (${pages.length} pages${extraLabel})`,
        photos: [...pages, ...extras],
        answer,
      });
    }
  }
  return cases.filter(({ name }) => !only || name.toLowerCase().includes(only.toLowerCase()));
}

/**
 * Leaves out differences that can't be told apart in a photo, or don't matter in a bio, such as a
 * period after a handle at the very end
 */
function normalizeStyle(text: string): string {
  return text
    .replace(/\.\s*$/, '')
    .replace(/[‘’ʼ′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

type DiffOp = { type: 'same' | 'del' | 'add'; word: string };

/** How to turn the words of `a` into the words of `b` */
function getWordOps(a: string, b: string): DiffOp[] {
  const x = a.split(/\s+/);
  const y = b.split(/\s+/);
  // Longest common subsequence, filled from the end
  const lcs = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      ops.push({ type: 'same', word: x[i++] });
      j++;
    } else if (j < y.length && (i === x.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
      ops.push({ type: 'add', word: y[j++] });
    } else {
      ops.push({ type: 'del', word: x[i++] });
    }
  }
  return ops;
}

/** How many words were added or left out on the way from `a` to `b` */
const countChanges = (a: string, b: string) =>
  getWordOps(a, b).filter(({ type }) => type !== 'same').length;

/**
 * How many words `found` has wrong, and how many more are wrong only in their italics, leaving
 * out differences in quote and dash styles
 */
function countErrors(expected: string, found: string) {
  const words = countChanges(
    normalizeStyle(expected).replace(/\*/g, ''),
    normalizeStyle(found).replace(/\*/g, ''),
  );
  const all = countChanges(normalizeStyle(expected), normalizeStyle(found));
  return { words, italics: Math.max(0, all - words) };
}

/** The words of `a` and `b` that differ, git word-diff style, with a few words around each change */
function diffWords(a: string, b: string, context = 4): string {
  const ops = getWordOps(a, b);
  const changed = ops.map(({ type }, k) => (type === 'same' ? -1 : k)).filter((k) => k >= 0);
  const shown = new Set<number>();
  for (const k of changed) {
    for (let n = Math.max(0, k - context); n <= Math.min(ops.length - 1, k + context); n++)
      shown.add(n);
  }
  let out = '';
  let last = -1;
  ops.forEach(({ type, word }, k) => {
    if (!shown.has(k)) return;
    if (last >= 0 && k !== last + 1) out += ' …';
    else if (last < 0 && k > 0) out += '…';
    out += ' ' + (type === 'same' ? word : type === 'del' ? `[-${word}-]` : `{+${word}+}`);
    last = k;
  });
  if (last < ops.length - 1) out += ' …';
  // Joins neighboring changes of the same kind: [-a-] [-b-] → [-a b-]
  return out
    .replace(/-\] \[-/g, ' ')
    .replace(/\+\} \{\+/g, ' ')
    .trim();
}

/** What kind of mistake a wrong bio has, the most telling first */
function classify(expected: string, found: string): string {
  const opening = (text: string) => normalizeStyle(text).split(' ').slice(0, 3).join(' ');
  const kinds: string[] = [];
  if (opening(expected).replace(/\*/g, '') !== opening(found).replace(/\*/g, ''))
    kinds.push('opening');
  const plainExpected = normalizeStyle(expected).replace(/\*/g, '');
  const plainFound = normalizeStyle(found).replace(/\*/g, '');
  if (plainExpected !== plainFound) {
    if (!kinds.length) kinds.push('words');
  } else if (normalizeStyle(expected) !== normalizeStyle(found)) {
    kinds.push('italics');
  } else {
    kinds.push('quote/dash style');
  }
  return kinds.join(', ');
}

interface Totals {
  bios: number;
  wordErrors: number;
  italicErrors: number;
  exact: number;
  styleOnly: number;
  missing: number;
  seconds: number;
  output: number;
  thinking: number;
  failed: number;
}

/** Wraps a client to keep the usage of the latest answer */
function recordUsage(client: AiClient) {
  const latest: { usage?: AiUsage; cached?: boolean } = {};
  const wrapped: AiClient = {
    async generateContent(params) {
      const response = await client.generateContent(params);
      latest.usage = response.usage;
      latest.cached = response.cached;
      return response;
    },
  };
  return { client: wrapped, latest };
}

const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: 'string', default: BIOS_MODEL },
      thinking: { type: 'string', default: BIOS_THINKING_LEVEL.toLowerCase() },
      resolution: { type: 'string', default: 'app' },
      'max-edge': { type: 'string', default: String(MAX_EDGE_PX) },
      only: { type: 'string' },
      fresh: { type: 'boolean', default: false },
    },
  });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing');
  const { client, latest } = recordUsage(createEvalClient(apiKey, !values.fresh));
  const service = createAiService({ client, logger: EVAL_LOGGER });
  const maxEdge = Number(values['max-edge']);
  const cases = await findCases(values.only);
  if (!cases.length) throw new Error(`No cases found in ${ANSWERS_DIR}`);

  const summaries: string[] = [];
  for (const model of list(values.model)) {
    for (const thinking of list(values.thinking)) {
      for (const resolution of list(values.resolution)) {
        if (!(thinking in THINKING_LEVELS)) throw new Error(`Unknown thinking level: ${thinking}`);
        if (!(resolution in RESOLUTIONS)) throw new Error(`Unknown resolution: ${resolution}`);
        const label = `${model}, thinking ${thinking}, resolution ${resolution}, ${maxEdge}px`;
        console.log(`\n${label}`);
        const totals: Totals = {
          bios: 0,
          wordErrors: 0,
          italicErrors: 0,
          exact: 0,
          styleOnly: 0,
          missing: 0,
          seconds: 0,
          output: 0,
          thinking: 0,
          failed: 0,
        };

        // One at a time, to stay under the free tier's requests-per-minute limit
        for (const { name, photos, answer } of cases) {
          const images = await Promise.all(
            photos.map(async (photo) => ({
              data: await sharp(path.join(PHOTOS_DIR, photo))
                .rotate()
                .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 85 })
                .toBuffer(),
              mimeType: 'image/jpeg' as const,
            })),
          );
          const knownNames = answer.bios.map((bio) => bio.name);
          totals.bios += answer.bios.length;
          try {
            const started = Date.now();
            const { bios } = await service.findBios(images, {
              model,
              knownNames,
              thinkingLevel: THINKING_LEVELS[thinking],
              mediaResolution: RESOLUTIONS[resolution],
            });
            const seconds = (Date.now() - started) / 1000;
            totals.seconds += seconds;
            totals.output += latest.usage?.output ?? 0;
            totals.thinking += latest.usage?.thinking ?? 0;

            const lines: string[] = [];
            let exact = 0;
            let styleOnly = 0;
            const matched = new Set<FoundBio>();
            for (const expected of answer.bios) {
              const found = bios.find(
                (bio) =>
                  !matched.has(bio) && findByName(bio.name, [{ nameAsBilled: expected.name }]),
              );
              if (!found) {
                totals.missing++;
                lines.push(`    MISSING ${expected.name}`);
                continue;
              }
              matched.add(found);
              // Roles aren't compared: the app only shows them for people who aren't in the cast
              const nameNote = found.name === expected.name ? '' : ` (read as "${found.name}")`;
              if (found.bio === expected.bio) {
                exact++;
                if (nameNote) lines.push(`    ${expected.name}: bio right${nameNote}`);
                continue;
              }
              if (normalizeStyle(found.bio) === normalizeStyle(expected.bio)) styleOnly++;
              const errors = countErrors(expected.bio, found.bio);
              totals.wordErrors += errors.words;
              totals.italicErrors += errors.italics;
              lines.push(
                `    ${expected.name} [${classify(expected.bio, found.bio)}]${nameNote}:\n      ${diffWords(expected.bio, found.bio)}`,
              );
            }
            totals.exact += exact;
            totals.styleOnly += styleOnly;

            const others = bios.filter((bio) => !matched.has(bio));
            const expectedOthers = answer.skipped.map((person) => person.name);
            const usage = latest.cached
              ? 'saved answer'
              : `${seconds.toFixed(1)}s, ${latest.usage?.output ?? '?'} tokens out (${latest.usage?.thinking ?? '?'} thinking)`;
            console.log(
              `  ${name}: ${exact}/${answer.bios.length} exact, ${exact + styleOnly}/${answer.bios.length} ignoring quote, dash and final-period style, ${usage}`,
            );
            lines.forEach((line) => console.log(line));
            if (others.length || expectedOthers.length) {
              console.log(
                `    not in the cast: ${others.map((bio) => (bio.role ? `${bio.name} (${bio.role})` : bio.name)).join('; ') || 'none'}`,
              );
              const unlisted = expectedOthers.filter(
                (other) => !others.some((bio) => findByName(bio.name, [{ nameAsBilled: other }])),
              );
              if (unlisted.length)
                console.log(`    skipped in the answer, but not read: ${unlisted.join('; ')}`);
            }
          } catch (error) {
            totals.failed++;
            console.log(`  ${name}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }

        const answered = cases.length - totals.failed;
        summaries.push(
          `${label}: ${totals.exact}/${totals.bios} exact, ${totals.exact + totals.styleOnly}/${totals.bios} ignoring style, ${totals.wordErrors} wrong words, ${totals.italicErrors} wrong italics, ${totals.missing} missing, ${totals.failed} failed` +
            (answered
              ? `, ${(totals.seconds / answered).toFixed(1)}s and ${Math.round(totals.output / answered)} tokens out (${Math.round(totals.thinking / answered)} thinking) per case`
              : ''),
        );
      }
    }
  }
  console.log(`\nSummary\n${summaries.map((line) => `  ${line}`).join('\n')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
