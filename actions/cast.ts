'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import {
  type ImportCastMembersPayload,
  type SaveCastPayload,
  ZImportCastMembersPayload,
  ZSaveCastPayload,
} from '@/types/cast';
import type { FoundBio } from '@/types/ai';
import type { FindPossibleMatchesPayload, NameMatches } from '@/types/people';
import { AiResponseError, parseBiosResponse } from '@/server/services/ai.service';
import castService from '@/server/services/cast.service';
import { redirectIfNotAuthed } from '@/server/auth/session';

export type CastMemberErrors = { nameAsBilled?: string };
export type CastRoleErrors = { nameAsBilled?: string; role?: string };

export type SaveCastResult = { saved: true } | SaveCastFailure;

export type SaveCastFailure = {
  saved: false;
  message: string;
  /** Field errors by position in the submitted members */
  memberErrors: CastMemberErrors[];
  /** Field errors by position in the submitted roles */
  roleErrors: CastRoleErrors[];
};

/** Saves the entire cast, or says what's wrong with it, by field where possible */
export async function saveCast(
  data: SaveCastPayload,
): Promise<SaveCastResult> {
  await redirectIfNotAuthed();

  const result = ZSaveCastPayload.safeParse(data);

  if (!result.success) {
    const { members, roles } = z.treeifyError(result.error).properties ?? {};
    return {
      saved: false,
      message:
        members?.errors[0] ??
        roles?.errors[0] ??
        'Please fix the highlighted fields',
      // `items` is sparse: Array.from fills the gaps left by valid rows
      memberErrors: Array.from(members?.items ?? [], (member) => ({
        nameAsBilled: member?.properties?.nameAsBilled?.errors[0],
      })),
      roleErrors: Array.from(roles?.items ?? [], (role) => ({
        nameAsBilled: role?.properties?.nameAsBilled?.errors[0],
        role: role?.properties?.role?.errors[0],
      })),
    };
  }

  const { performanceId } = result.data;
  try {
    await castService.saveCast(result.data);
  } catch (error) {
    return {
      saved: false,
      message: error instanceof Error ? error.message : 'Could not save cast',
      memberErrors: [],
      roleErrors: [],
    };
  }
  revalidateCastPages(performanceId);
  return { saved: true };
}

/** Refreshes every page that shows a performance's cast */
function revalidateCastPages(performanceId: string) {
  revalidatePath(`/performances/${performanceId}`);
  revalidatePath(`/performances/${performanceId}/cast/edit`);
  revalidatePath(`/performances/${performanceId}/cast/headshots`);
  revalidatePath(`/performances/${performanceId}/cast/bios`);
}

export type ImportMembersResult =
  | { saved: true }
  | { saved: false; message: string };

/**
 * Saves headshots cropped from a photo of a playbill page, already uploaded, adding anyone who
 * isn't in the cast yet. The browser marks each new name as confirmed, after the user reviews them.
 */
export async function importHeadshots(
  data: ImportCastMembersPayload,
): Promise<ImportMembersResult> {
  return importMembers(data, {
    invalidMessage: 'Some headshots are missing a name or image',
    failedMessage: 'Could not save headshots',
  });
}

/**
 * Saves bios read from photos of a playbill's bio pages, after the user has checked them. Each is
 * matched to a cast member by id, or adds someone new whom the user confirmed.
 */
export async function importBios(
  data: ImportCastMembersPayload,
): Promise<ImportMembersResult> {
  return importMembers(data, {
    invalidMessage: 'Some bios are missing a name',
    failedMessage: 'Could not save bios',
  });
}

export type ReadPastedBiosResult =
  | { read: true; bios: FoundBio[] }
  | { read: false; message: string };

/**
 * Reads bios the user pasted, for pages the app's own AI can't read. They're in the same JSON the
 * AI answers with, which the `read-bios` Claude skill writes, and are tidied in the same way.
 * Saves nothing.
 */
export async function readPastedBios(text: string): Promise<ReadPastedBiosResult> {
  await redirectIfNotAuthed();

  const parsed = z.string().safeParse(text);
  if (!parsed.success || !parsed.data.trim()) {
    return { read: false, message: 'Paste the bios first' };
  }
  // Copied from a chat, the JSON can come with the Markdown code fence around it
  const json = parsed.data.trim().replace(/^```\w*\s*|\s*```$/g, '');
  try {
    const { bios } = parseBiosResponse(json);
    return bios.length
      ? { read: true, bios }
      : { read: false, message: 'There are no bios in this text' };
  } catch (error) {
    if (!(error instanceof AiResponseError)) throw error;
    return {
      read: false,
      message: `This text isn’t in the right format (${error.problem}). Copy all of it, from the first { to the last }.`,
    };
  }
}

/**
 * Saves what the user said about the people from other shows a saved member may be, right away
 * rather than with a form: a `personId` merges the member's person into that one, and
 * `rejectedPersonIds` stops suggesting those people for them.
 */
export async function savePersonMatch(
  data: ImportCastMembersPayload,
): Promise<ImportMembersResult> {
  return importMembers(data, {
    invalidMessage: 'Could not save that answer',
    failedMessage: 'Could not save that answer',
  });
}

/** Adds what one page of a playbill says about each person to the cast, then refreshes its pages */
async function importMembers(
  data: ImportCastMembersPayload,
  { invalidMessage, failedMessage }: { invalidMessage: string; failedMessage: string },
): Promise<ImportMembersResult> {
  await redirectIfNotAuthed();

  const parsed = ZImportCastMembersPayload.safeParse(data);
  if (!parsed.success) return { saved: false, message: invalidMessage };
  const { performanceId } = parsed.data;
  try {
    const result = await castService.importCastMembers(parsed.data);
    if (!result.saved) {
      return {
        saved: false,
        message: `Not in the cast yet: ${result.unmatchedNames.join(', ')}`,
      };
    }
  } catch (error) {
    return {
      saved: false,
      message: error instanceof Error ? error.message : failedMessage,
    };
  }
  revalidateCastPages(performanceId);
  return { saved: true };
}

/**
 * Finds people from other performances who may be the people with these names, for the user to
 * link or mark as different before saving. Only used while editing a cast, so it needs a signed-in
 * user, like the saves it leads to.
 */
export async function findPossibleMatches(
  data: FindPossibleMatchesPayload,
): Promise<NameMatches[]> {
  await redirectIfNotAuthed();
  return castService.findPossibleMatches(data);
}
