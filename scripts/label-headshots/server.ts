// Must be the first import: reads GEMINI_API_KEY from .env
import 'dotenv/config';
import { createServer } from 'http';
import { readdir, readFile } from 'fs/promises';
import path from 'path';
import { parseArgs } from 'util';
import { createEvalClient, runStrategy } from '../ai-eval/strategies';
import {
  HEADSHOT_PHOTOS_DIR as PHOTOS_DIR,
  type Labels,
  readLabels as readLabelsAt,
  writeLabels as writeLabelsAt,
  ZLabels,
} from './labels';

/**
 * Dev-only: a local editor for the correct answer on each headshot page, the "labels" that
 * `pnpm ai:eval` scores the AI against. An AI pass fills in a first guess for each photo that
 * has no labels yet, then you drag the corners into place in the browser and save.
 *
 * Labels are saved next to each photo as `<photo>.labels.json`. Like the photos, they stay out
 * of git. Nothing here is part of the app, so it uses plain HTML rather than components/ui.
 *
 * Run with: pnpm ai:label [--port 4321] [--model gemini-4-helium] [--no-seed]
 */

const PHOTO_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const readLabels = (photo: string) => readLabelsAt(path.join(PHOTOS_DIR, photo));
const writeLabels = (photo: string, labels: Labels) =>
  writeLabelsAt(path.join(PHOTOS_DIR, photo), labels);

async function listPhotos(): Promise<string[]> {
  const entries = await readdir(PHOTOS_DIR);
  return entries.filter((name) => PHOTO_TYPES[path.extname(name).toLowerCase()]).sort();
}

/** Asks the AI for its best guess at every headshot's corners, as a starting point to correct */
async function seedLabels(apiKey: string, model: string, photo: string): Promise<Labels> {
  const headshots = await runStrategy('corners', {
    client: createEvalClient(apiKey),
    model,
    photoPath: path.join(PHOTOS_DIR, photo),
  });
  return { reviewed: false, seededBy: model, headshots };
}

async function main() {
  const { values } = parseArgs({
    options: {
      port: { type: 'string', default: '4321' },
      model: { type: 'string', default: 'gemini-4-helium' },
      'no-seed': { type: 'boolean', default: false },
    },
  });

  const photos = await listPhotos();
  if (!photos.length) throw new Error(`No photos in ${PHOTOS_DIR}`);

  if (!values['no-seed']) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Run with --no-seed to label by hand.');
    for (const photo of photos) {
      if (await readLabels(photo)) continue;
      process.stdout.write(`AI first pass: ${photo}… `);
      try {
        await writeLabels(photo, await seedLabels(apiKey, values.model, photo));
        console.log('done');
      } catch (error) {
        // An empty start still lets you label the photo by hand
        console.log(`failed (${error instanceof Error ? error.message : error}), starting empty`);
        await writeLabels(photo, { reviewed: false, headshots: [] });
      }
    }
  }

  const editorHtml = await readFile(path.join(import.meta.dirname, 'editor.html'));

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const [, route, encoded] = url.pathname.split('/');
      const name = encoded ? decodeURIComponent(encoded) : '';
      // Only photos from the folder listing, so a request can't reach any other file
      const photo = photos.includes(name) ? name : null;

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(editorHtml);
      } else if (req.method === 'GET' && url.pathname === '/api/photos') {
        const list = await Promise.all(
          photos.map(async (p) => ({ photo: p, labels: await readLabels(p) })),
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(list));
      } else if (req.method === 'GET' && route === 'photos' && photo) {
        res.writeHead(200, { 'Content-Type': PHOTO_TYPES[path.extname(photo).toLowerCase()] });
        res.end(await readFile(path.join(PHOTOS_DIR, photo)));
      } else if (req.method === 'PUT' && route === 'labels' && photo) {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const labels = ZLabels.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        await writeLabels(photo, labels);
        res.writeHead(204);
        res.end();
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    } catch (error) {
      console.error(error);
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end(error instanceof Error ? error.message : 'Bad request');
    }
  });

  // Local only: the photos are real playbills
  server.listen(Number(values.port), '127.0.0.1', () => {
    console.log(`\nLabel editor: http://localhost:${values.port}`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
