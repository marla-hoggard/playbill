import { createHash } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import type { GenerateContentParameters } from '@google/genai';
import type { AiClient } from '@/server/services/ai.service';

/**
 * Identifies a request by everything that can affect its answer. Leaves out how the request is
 * sent, such as its timeout, so changing that doesn't make every saved answer useless.
 */
function getCacheKey({ config, ...params }: GenerateContentParameters): string {
  const { httpOptions: _httpOptions, abortSignal: _abortSignal, ...answerConfig } = config ?? {};
  const request = { ...params, ...(config && { config: answerConfig }) };
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

/**
 * Wraps an AI client so each answer can be saved in `dir` and reused for an identical request: the
 * same model, prompt, settings and image bytes. For development and `pnpm ai:eval` only, where the
 * free tier allows a few requests a day. Reused answers are marked `cached`. Changing the prompt or the image asks again.
 *
 * A new answer is saved only when the caller calls its `save`, once it has read the answer
 * successfully. Otherwise an unreadable answer would come back on every later try.
 */
export function createCachingAiClient(client: AiClient, dir: string): AiClient {
  return {
    async generateContent(params) {
      const file = path.join(dir, `${getCacheKey(params)}.json`);

      const saved = await readFile(file, 'utf8').catch(() => null);
      // Answers saved before usage was recorded have none
      if (saved !== null) {
        const { text, usage } = JSON.parse(saved);
        return { text, ...(usage && { usage }), cached: true };
      }

      const response = await client.generateContent(params);
      return {
        ...response,
        async save() {
          await mkdir(dir, { recursive: true });
          await writeFile(
            file,
            JSON.stringify({ model: params.model, text: response.text, usage: response.usage }),
          );
        },
      };
    },
  };
}
