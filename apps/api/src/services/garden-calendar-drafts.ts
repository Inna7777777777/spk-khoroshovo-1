import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';

export const GARDEN_DRAFT_IDEMPOTENCY_PATHS = [
  new RegExp('^/api/garden-calendar/drafts$'),
  new RegExp('^/api/garden-calendar/drafts/[^/]+/update$'),
] as const;

export type GardenCalendarDraftInput = {
  title: string;
  date: Date;
  description?: string | null;
};
export type GardenCalendarDraftUpdate = {
  baseVersion: number;
  title?: string;
  date?: Date;
  description?: string | null;
};
type DraftRow = {
  id: string; userId: string; title: string; date: Date; description: string | null;
  version: number; createdAt: Date; updatedAt: Date;
};

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

export async function listGardenCalendarDrafts(db: PrismaClient, actor: AuthenticatedActor): Promise<DraftRow[]> {
  return db.gardenCalendarDraft.findMany({ where: { userId: actor.userId }, orderBy: { updatedAt: 'desc' } });
}

export async function createGardenCalendarDraft(
  db: PrismaClient, actor: AuthenticatedActor, input: GardenCalendarDraftInput,
): Promise<{ status: 201 | 400; body: DraftRow | { error: string } }> {
  if (!validText(input.title, 160) || !(input.date instanceof Date) || Number.isNaN(input.date.getTime()) ||
      (input.description != null && (typeof input.description !== 'string' || input.description.length > 4000))) {
    return { status: 400, body: { error: 'INVALID_GARDEN_DRAFT' } };
  }
  const row = await db.gardenCalendarDraft.create({ data: {
    userId: actor.userId, title: input.title.trim(), date: input.date,
    description: input.description?.trim() || null,
  } });
  return { status: 201, body: row };
}

export async function updateGardenCalendarDraft(
  db: PrismaClient, actor: AuthenticatedActor, draftId: string, input: GardenCalendarDraftUpdate,
): Promise<{ status: 200 | 400 | 404 | 409; body: DraftRow | { error: string; current?: DraftRow } }> {
  if (!draftId || !Number.isInteger(input.baseVersion) || input.baseVersion < 1 ||
      (input.title !== undefined && !validText(input.title, 160)) ||
      (input.date !== undefined && (!(input.date instanceof Date) || Number.isNaN(input.date.getTime()))) ||
      (input.description !== undefined && input.description !== null &&
        (typeof input.description !== 'string' || input.description.length > 4000))) {
    return { status: 400, body: { error: 'INVALID_GARDEN_DRAFT_UPDATE' } };
  }
  return db.$transaction(async tx => {
    const changed = await tx.gardenCalendarDraft.updateMany({
      where: { id: draftId, userId: actor.userId, version: input.baseVersion },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.date !== undefined ? { date: input.date } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        version: { increment: 1 },
        updatedAt: new Date(),
      },
    });
    if (changed.count === 1) {
      const updated = await tx.gardenCalendarDraft.findFirst({ where: { id: draftId, userId: actor.userId } });
      if (!updated) throw new Error('GARDEN_DRAFT_DISAPPEARED_AFTER_UPDATE');
      return { status: 200 as const, body: updated };
    }
    const current = await tx.gardenCalendarDraft.findFirst({ where: { id: draftId, userId: actor.userId } });
    if (!current) return { status: 404 as const, body: { error: 'GARDEN_DRAFT_NOT_FOUND' } };
    return { status: 409 as const, body: { error: 'VERSION_CONFLICT', current } };
  });
}
