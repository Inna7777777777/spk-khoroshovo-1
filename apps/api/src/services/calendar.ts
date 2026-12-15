import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

export async function listCalendarEvents(db: PrismaClient, actor: AuthenticatedActor, range?: { from?: Date; to?: Date }) {
  requirePermission(actor, 'calendar:read');
  if (range?.from && range?.to && range.from > range.to) throw new RangeError('Invalid calendar range');
  return db.calendarEvent.findMany({
    where: { ...(range?.from || range?.to ? { startsAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lte: range.to } : {}) } } : {}) },
    orderBy: { startsAt: 'asc' },
  });
}

export async function createCalendarEvent(db: PrismaClient, actor: AuthenticatedActor, input: { title: string; kind: string; startsAt: Date; endsAt: Date; description?: string | null }) {
  requirePermission(actor, 'calendar:write');
  if (!input.title.trim() || input.endsAt < input.startsAt) throw new RangeError('Invalid calendar event');
  return db.$transaction(async (tx) => {
    const event = await tx.calendarEvent.create({ data: { ...input, title: input.title.trim() } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'CALENDAR_EVENT_CREATED', entity: 'CalendarEvent', entityId: event.id });
    return event;
  });
}
