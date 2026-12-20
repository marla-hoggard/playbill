import { createHash } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import type { AiClient } from '@/server/services/ai.service';

/**
 * Wraps an AI client so each answer is saved in `dir` and reused for an identical request: the
 * same model, prompt, settings and image bytes. For development and `pnpm ai:eval` only, where the
 * free tier allows a few requests a day. Changing the prompt or the image asks again.
 */
export function createCachingAiClient(client: AiClient, dir: string): AiClient {
  return {
    async generateContent(params) {
      const key = createHash('sha256').update(JSON.stringify(params)).digest('hex');
      const file = path.join(dir, `${key}.json`);

      const saved = await readFile(file, 'utf8').catch(() => null);
      // Answers saved before usage was recorded have none
      if (saved !== null) {
        const { text, usage } = JSON.parse(saved);
        return { text, ...(usage && { usage }) };
      }

      const response = await client.generateContent(params);
      await mkdir(dir, { recursive: true });
      await writeFile(
        file,
        JSON.stringify({ model: params.model, text: response.text, usage: response.usage }),
      );
      return response;
    },
  };
}
