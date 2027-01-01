import { spawnSync } from 'child_process';
import { readFile } from 'fs/promises';
import { parseArgs } from 'util';
import { parseBiosResponse } from '@/server/services/ai.service';

/**
 * Dev-only, for the `read-bios` Claude skill: checks that a file of bios can be pasted into the
 * app's bios page, and prints each one as the app will fill it in, without its header. --copy also
 * puts the file's text on the clipboard (macOS only).
 *
 * Run with: pnpm bios:check <file> [--copy]
 * The file is in the format Gemini answers with, `BIOS_RESPONSE_SCHEMA` in the AI service.
 */
async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { copy: { type: 'boolean', default: false } },
  });
  const [file] = positionals;
  if (!file) throw new Error('Usage: pnpm bios:check <file> [--copy]');

  const text = await readFile(file, 'utf8');
  const { bios } = parseBiosResponse(text);
  if (!bios.length) throw new Error('No bios in this file');

  for (const { name, role, bio } of bios) {
    console.log(`${name}${role ? ` (${role})` : ''}\n${bio}\n`);
  }
  console.log(`${bios.length} bios, ready to paste`);

  if (values.copy) {
    // Without a UTF-8 locale, pbcopy garbles accents and curly quotes
    const { error, status } = spawnSync('pbcopy', {
      input: text,
      env: { ...process.env, LC_CTYPE: 'UTF-8' },
    });
    if (error || status) throw new Error('Could not copy to the clipboard');
    console.log('Copied to the clipboard');
  }
}

main().catch((error) => {
  // The problem says what's wrong with the format, which the message, written for the app, doesn't
  console.error(error instanceof Error && 'problem' in error ? error.problem : error);
  process.exitCode = 1;
});
