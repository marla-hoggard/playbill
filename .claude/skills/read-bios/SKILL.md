---
name: read-bios
description: Transcribe photos of a playbill's bio pages into text to paste into the app's bios page, for pages Gemini blocks (the "recitation" error) or can't read. Use when the user shares bio page photos or asks to read or extract bios.
argument-hint: [attached photos, or file names in tests/fixtures/images/bios]
---

# Read bios

Transcribe every bio on the photos into one block of JSON that the user pastes into "Paste bios" on `/performances/[id]/cast/bios`. The app removes headers, adds first names, matches people to the cast, and lets the user check everything before saving. Don't write to a database.

Photos: $ARGUMENTS

## 1. Find the photos

- **Attached to the chat:** read them directly. If a file path came with one, use the file for zooming in.
- **File names or paths:** look for bare names in `tests/fixtures/images/bios/` (gitignored). Match loosely, since names have spaces and mixed capitals.
- **Neither:** ask the user to attach the photos, in page order.

Use the order given as the page order. All of the photos go in one result.

## 2. Read them

Follow the rules in `BIOS_PROMPT` in `server/services/ai.service.ts`. Read it each time rather than working from memory; it's the only copy of the rules.

- With a file, crop each column into overlapping pieces in the scratchpad and read those, since italics and punctuation are hard to judge on a full spread. Use `sharp`, which is installed here, and call `.rotate()` first: phone photos store their rotation separately, and `sips` crops the wrong area when they do. Apply it in its own step, as in `const upright = await sharp(photo).rotate().toBuffer()`, then `sharp(upright).extract({ left, top, width, height }).toFile(piece)`. Never change the original.
- With only an attached image, it may have been scaled down. If any text or italics can't be read with confidence, say which, and ask for the original in `tests/fixtures/images/bios/`. Never guess at words or fill them in from knowledge of the person.
- Include everyone with a bio, even people who aren't in the cast. The app leaves them out unless the user adds them.
- If a bio runs off the photo, transcribe what's visible and tell the user.

## 3. Write and check the JSON

Write it to `bios.json` in the scratchpad, never in the repo:

```json
{
  "bios": [
    {
      "name": "Claire Kwon",
      "firstName": "Claire",
      "role": "Claire",
      "bio": "CLAIRE KWON (Claire) is a proud Korean-American. Broadway: *Wicked*."
    }
  ]
}
```

`bio` starts with the printed header, which the app uses and removes. Leave `role` as `""` if none is printed. If the header is possessive, as in "SIMON STEPHENS’ (Playwright) plays have been", set `firstName` to the whole possessive name, "Simon Stephens’", so the bio doesn't begin "Simon plays have been". Escape straight double quotes as `\"`, and keep curly ones as printed.

Then run:

```bash
pnpm bios:check <scratchpad>/bios.json --copy
```

It prints each bio as the app will fill it in and copies the JSON to the clipboard. Compare that output with the photos once more, and check that no header is left at the start of a bio. Fix and rerun if needed.

## 4. Hand it over

Keep it short:

1. Say how many bios there are and that they're on the clipboard, ready for "Paste bios". Link the file by its full path too, in case the clipboard gets replaced. Don't repeat all of the bios in the chat.
2. List anything to check against the page: uncertain words or italics, cut-off bios, and oddities that are really printed that way.

Give all feedback about the bios, here and in any later message, in the order the bios page shows them, so the user can go down the page once:

- Use one list with one bullet per person, starting with their name in bold. Put everything about that person in their bullet, and say what kind of note each is ("cut off", "uncertain", "printed that way"). Don't group the list by kind of note, or move important ones to the top.
- The page shows cast members in the saved cast's order, then everyone else under "Not in the cast", in the order they were read. Use the cast order if it's known from the conversation. Otherwise use the order of the bios in the photos, with the creative team last, and say that the list is in printed order, since the saved cast's order can differ.
- If one note covers several people, repeat it in each person's bullet.
