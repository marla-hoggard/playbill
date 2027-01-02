/* eslint-disable no-restricted-globals  */
// This file uses the `performance` global intentionally, so we disable the eslint rule that would normally block it.

// Must be the first import: reads GEMINI_API_KEY from .env
import 'dotenv/config';
import { mkdir, readdir, writeFile } from 'fs/promises';
import path from 'path';
import { parseArgs } from 'util';
import sharp from 'sharp';
import { type AiClient, type AiUsage, HEADSHOTS_MODEL } from '@/server/services/ai.service';
import { HEADSHOT_PHOTOS_DIR, type Labels, readLabels } from '../label-headshots/labels';
import { ACCEPTABLE_ERROR, type PhotoScore, scorePhoto, summarize } from './score';
import type { FoundHeadshot } from '@/types/ai';
import { createEvalClient, mimeTypeOf, runStrategy, type Strategy, STRATEGIES } from './strategies';

/**
 * Dev-only: runs real playbill photos through each way of finding headshots, scores the corners
 * against the labels made with `pnpm ai:label`, and writes an HTML report that draws the labels
 * (green) and the AI's corners (red) on each photo. The photos and labels stay out of git.
 *
 * Run with: pnpm ai:eval [--strategy corners,zoom] [--model gemini-a] [--zoom-model gemini-b] [--fresh] [photo ...]
 * --zoom-model sends zoom's close-ups to another model than the first pass, such as a cheaper one.
 * --snap moves the AI's corners onto each picture's printed edge, found in the photo by code.
 *   --snap-range sets how far it searches, as a fraction of each picture's size (default 0.1).
 * --cached-only only scores saved answers, never asking Gemini, so it can't use up requests.
 * Defaults to every photo in tests/fixtures/images/headshots and every strategy.
 *
 * Answers are saved in tests/fixtures/images/ai-cache and reused for the same request, so only a
 * changed prompt, strategy or model uses up the free tier's daily limit. The AI's answers vary,
 * so to see how steady a result is, use --fresh to ask again without the saved answers.
 */

/** Tokens a photo's requests used, summed. `unrecorded` counts saved answers from before usage was kept. */
interface RunUsage extends AiUsage {
  requests: number;
  unrecorded: number;
}

interface Run {
  strategy: Strategy;
  photo: string;
  seconds: number;
  usage: RunUsage;
  found?: FoundHeadshot[];
  score?: PhotoScore;
  error?: string;
}

async function listPhotos(inputs: string[]): Promise<string[]> {
  const files: string[] = [];
  for (const input of inputs) {
    const entries = await readdir(input).catch(() => null);
    if (!entries) files.push(input);
    else files.push(...entries.filter((e) => mimeTypeOf(e)).map((e) => path.join(input, e)));
  }
  return files.sort();
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n: number) => (Number.isNaN(n) ? '–' : `${(n * 100).toFixed(1)}%`);

function polygons(headshots: { corners: { x: number; y: number }[] }[], className: string) {
  return headshots
    .map(({ corners }) => {
      const points = corners.map(({ x, y }) => `${x * 1000},${y * 1000}`).join(' ');
      return `<polygon class="${className}" points="${points}"/>`;
    })
    .join('');
}

function renderReport(
  runs: Run[],
  strategies: Strategy[],
  labelsByPhoto: Map<string, Labels | null>,
  reportDir: string,
  models: string,
): string {
  const rows = strategies.map((strategy) => {
    const ofStrategy = runs.filter((r) => r.strategy === strategy);
    const scores = ofStrategy.flatMap((r) => (r.score ? [r.score] : []));
    const s = summarize(scores);
    const seconds = ofStrategy.reduce((sum, r) => sum + r.seconds, 0) / ofStrategy.length;
    const tokens = formatUsage(ofStrategy);
    const errors = ofStrategy.filter((r) => r.error).length;
    return `<tr><th>${strategy}</th><td>${pct(s.acceptable)}</td><td>${pct(s.nearlyAcceptable)}</td><td>${pct(s.medianCorner)}</td><td>${pct(s.p90Corner)}</td><td>${pct(s.maxCorner)}</td><td>${s.missed}</td><td>${s.extra}</td><td>${s.namesCorrect}/${s.headshots - s.missed}</td><td>${seconds.toFixed(1)}s</td><td>${escapeHtml(tokens)}</td><td>${errors}</td></tr>`;
  });

  const sections = runs.map(({ strategy, photo, seconds, found, score, error }) => {
    const labels = labelsByPhoto.get(photo);
    const src = escapeHtml(encodeURI(path.relative(reportDir, photo)));
    const names = score?.wrongNames.length
      ? `<p>Names: ${score.wrongNames.map(({ expected, found: f }) => `${escapeHtml(f)} (should be ${escapeHtml(expected)})`).join(', ')}</p>`
      : '';
    return `<section>
  <h2>${escapeHtml(path.basename(photo))} <small>${strategy} · ${seconds.toFixed(1)}s · ${found?.length ?? 0} found${score ? ` · ${score.worstErrors.filter((e) => e !== null && e <= ACCEPTABLE_ERROR).length}/${score.worstErrors.length} acceptable` : ''}</small></h2>
  ${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}${names}
  <div class="photo"><img src="${src}"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none">${polygons(labels?.headshots ?? [], 'label')}${polygons(found ?? [], 'found')}</svg></div>
</section>`;
  });

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>AI eval</title><style>
  body { font-family: system-ui, sans-serif; margin: 2rem; }
  table { border-collapse: collapse; margin-bottom: 2rem; }
  th, td { padding: 0.3rem 0.75rem; border-bottom: 1px solid #ddd; text-align: right; }
  th:first-child { text-align: left; }
  h2 small { font-weight: normal; color: #666; }
  .photo { position: relative; width: min(1100px, 95vw); }
  .photo img { width: 100%; display: block; }
  .photo svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  polygon { fill: none; vector-effect: non-scaling-stroke; stroke-width: 1.5; }
  .label { stroke: #16a34a; }
  .found { stroke: #e11d48; }
  .error { color: #b91c1c; }
</style></head><body>
<p><strong>${escapeHtml(models)}</strong></p>
<p>Corner error is a share of the headshot's size. "Acceptable" means every corner is within ${pct(ACCEPTABLE_ERROR)}, which trimming the crop would hide. Green: labels. Red: the AI.</p>
<table><tr><th>Strategy</th><th>Acceptable</th><th>Within ${pct(ACCEPTABLE_ERROR * 2)}</th><th>Median corner</th><th>90th pct</th><th>Worst</th><th>Missed</th><th>Extra</th><th>Names right</th><th>Time / photo</th><th>Tokens / photo</th><th>Failed</th></tr>
${rows.join('\n')}</table>
${sections.join('\n')}</body></html>`;
}

const emptyUsage = (): RunUsage => ({
  input: 0,
  output: 0,
  thinking: 0,
  requests: 0,
  unrecorded: 0,
});

/** Average tokens per photo across runs, such as "1,465 in / 3,200 out (2,100 thinking), 1 request" */
function formatUsage(runs: Run[]): string {
  const recorded = runs.filter((r) => r.usage.requests > 0 && r.usage.unrecorded === 0);
  if (!recorded.length) return 'tokens not recorded';
  const average = (pick: (u: RunUsage) => number) =>
    Math.round(
      recorded.reduce((sum, r) => sum + pick(r.usage), 0) / recorded.length,
    ).toLocaleString('en-US');
  const requests = average((u) => u.requests);
  const skipped = runs.length - recorded.length;
  return `${average((u) => u.input)} in / ${average((u) => u.output)} out (${average((u) => u.thinking)} thinking), ${requests} ${requests === '1' ? 'request' : 'requests'}${skipped ? `; ${skipped} photo(s) without counts` : ''}`;
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      strategy: { type: 'string', default: STRATEGIES.join(',') },
      model: { type: 'string' },
      'zoom-model': { type: 'string' },
      snap: { type: 'boolean', default: false },
      'snap-range': { type: 'string' },
      'cached-only': { type: 'boolean', default: false },
      fresh: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing');
  const model = values.model ?? process.env.GEMINI_HEADSHOTS_MODEL ?? HEADSHOTS_MODEL;
  const zoomModel = values['zoom-model'] ?? model;
  const models = `Model: ${model}${zoomModel !== model ? `, zoom close-ups: ${zoomModel}` : ''}${values.snap ? `, corners snapped to printed edges${values['snap-range'] ? ` (range ${values['snap-range']})` : ''}` : ''}`;
  console.log(models);
  const strategies = values.strategy.split(',').map((s) => {
    const strategy = STRATEGIES.find((name) => name === s.trim());
    if (!strategy)
      throw new Error(`Unknown strategy "${s}". Choose from: ${STRATEGIES.join(', ')}`);
    return strategy;
  });
  const cachedClient = createEvalClient(apiKey, !values.fresh, values['cached-only']);
  // Adds up the tokens each photo's requests use, to see what a strategy costs
  let usage = emptyUsage();
  const client: AiClient = {
    async generateContent(params) {
      const response = await cachedClient.generateContent(params);
      usage.requests++;
      if (response.usage) {
        usage.input += response.usage.input;
        usage.output += response.usage.output;
        usage.thinking += response.usage.thinking;
      } else {
        usage.unrecorded++;
      }
      return response;
    },
  };
  const photos = await listPhotos(positionals.length ? positionals : [HEADSHOT_PHOTOS_DIR]);
  if (!photos.length) throw new Error('No photos found');

  const labelsByPhoto = new Map<string, Labels | null>();
  const sizes = new Map<string, { width: number; height: number }>();
  for (const photo of photos) {
    labelsByPhoto.set(photo, await readLabels(photo));
    const { width, height } = await sharp(photo).metadata();
    sizes.set(photo, { width, height });
  }

  const runs: Run[] = [];
  for (const strategy of strategies) {
    // One at a time, to stay under the free tier's requests-per-minute limit
    for (const photo of photos) {
      const started = performance.now();
      usage = emptyUsage();
      const result: Run = { strategy, photo, seconds: 0, usage };
      try {
        result.found = await runStrategy(strategy, {
          client,
          model,
          zoomModel,
          snap: values.snap,
          snapRange: values['snap-range'] ? Number(values['snap-range']) : undefined,
          photoPath: photo,
        });
        const labels = labelsByPhoto.get(photo);
        const size = sizes.get(photo);
        if (labels && size) result.score = scorePhoto(labels, result.found, size);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // The free tier allows a few requests per model per day, and the rest would fail too
        if (message.includes('PerDay') || message.includes('daily limit')) {
          throw new Error(
            `Daily request limit reached. Try tomorrow, another --model, or a paid key.`,
          );
        }
        result.error = message.slice(0, 200);
      }
      result.seconds = (performance.now() - started) / 1000;
      runs.push(result);
      const acceptable = result.score?.worstErrors.filter(
        (e) => e !== null && e <= ACCEPTABLE_ERROR,
      ).length;
      console.log(
        `${strategy.padEnd(14)} ${path.basename(photo).padEnd(30)} ${result.seconds.toFixed(1).padStart(5)}s  ${
          result.error ??
          `${result.found?.length} found, ${acceptable ?? '?'}/${result.score?.worstErrors.length ?? '?'} acceptable`
        }  ${formatUsage([result])}`,
      );
    }
  }

  console.log(
    '\nstrategy       acceptable  within 2x  median  p90     worst   missed  names    tokens per photo',
  );
  for (const strategy of strategies) {
    const s = summarize(runs.flatMap((r) => (r.strategy === strategy && r.score ? [r.score] : [])));
    console.log(
      `${strategy.padEnd(14)} ${pct(s.acceptable).padStart(10)} ${pct(s.nearlyAcceptable).padStart(10)} ${pct(s.medianCorner).padStart(7)} ${pct(s.p90Corner).padStart(7)} ${pct(s.maxCorner).padStart(7)} ${String(s.missed).padStart(7)}  ${`${s.namesCorrect}/${s.headshots - s.missed}`.padEnd(7)}  ${formatUsage(runs.filter((r) => r.strategy === strategy))}`,
    );
  }

  const reportDir = path.join(
    path.dirname(HEADSHOT_PHOTOS_DIR),
    'eval-output',
    new Date().toISOString().replace(/[:.]/g, '-'),
  );
  await mkdir(reportDir, { recursive: true });
  await writeFile(path.join(reportDir, 'results.json'), JSON.stringify(runs, null, 2));
  await writeFile(
    path.join(reportDir, 'report.html'),
    renderReport(runs, strategies, labelsByPhoto, reportDir, models),
  );
  console.log(`\nReport: ${path.join(reportDir, 'report.html')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
