import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { createCachingAiClient } from '@/server/services/ai-cache';

const request = (text: string) => ({
  model: 'test-model',
  contents: [{ role: 'user', parts: [{ text }] }],
});

describe('createCachingAiClient', () => {
  let dir: string;
  const inner = { generateContent: vi.fn() };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ai-cache-'));
    inner.generateContent.mockImplementation(async ({ contents }) => ({
      text: `answer to ${contents[0].parts[0].text}`,
    }));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true });
  });

  it('asks once for the same request, and reuses the saved answer', async () => {
    const client = createCachingAiClient(inner, dir);

    const first = await client.generateContent(request('a page'));
    const second = await client.generateContent(request('a page'));

    expect(first).toEqual({ text: 'answer to a page' });
    expect(second).toEqual({ ...first, cached: true });
    expect(inner.generateContent).toHaveBeenCalledTimes(1);
  });

  it('keeps saved answers for a new client using the same folder', async () => {
    await createCachingAiClient(inner, dir).generateContent(request('a page'));

    const answer = await createCachingAiClient(inner, dir).generateContent(request('a page'));

    expect(answer).toEqual({ text: 'answer to a page', cached: true });
    expect(inner.generateContent).toHaveBeenCalledTimes(1);
  });

  it('asks again when anything in the request changes', async () => {
    const client = createCachingAiClient(inner, dir);

    await client.generateContent(request('a page'));
    await client.generateContent(request('another page'));
    await client.generateContent({ ...request('a page'), model: 'other-model' });

    expect(inner.generateContent).toHaveBeenCalledTimes(3);
  });

  it('reuses an answer when only the way the request is sent changes', async () => {
    const client = createCachingAiClient(inner, dir);
    const config = { responseMimeType: 'application/json' };

    await client.generateContent({ ...request('a page'), config });
    await client.generateContent({
      ...request('a page'),
      config: {
        ...config,
        httpOptions: { timeout: 45_000 },
        abortSignal: new AbortController().signal,
      },
    });

    expect(inner.generateContent).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when the request fails, so the next try asks again', async () => {
    inner.generateContent.mockRejectedValueOnce(new Error('Overloaded'));
    const client = createCachingAiClient(inner, dir);

    await expect(client.generateContent(request('a page'))).rejects.toThrow('Overloaded');
    await client.generateContent(request('a page'));

    expect(inner.generateContent).toHaveBeenCalledTimes(2);
  });

  it('keeps each answer’s token usage', async () => {
    const usage = { input: 1465, output: 3000, thinking: 2100 };
    inner.generateContent.mockResolvedValue({ text: 'an answer', usage });

    await createCachingAiClient(inner, dir).generateContent(request('a page'));
    const reused = await createCachingAiClient(inner, dir).generateContent(request('a page'));

    expect(reused).toEqual({ text: 'an answer', usage, cached: true });
    expect(inner.generateContent).toHaveBeenCalledTimes(1);
  });
});
