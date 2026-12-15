import type { PrismaClient } from '@spk/db';

export async function listCalendarEvents(db: PrismaClient, range?: { from?: Date; to?: Date }) {
  return db.calendarEvent.findMany({
    where: {
      ...(range?.from || range?.to ? {
        startsAt: {
          ...(range.from ? { gte: range.from } : {}),
          ...(range.to ? { lte: range.to } : {}),
        },
      } : {}),
    },
    orderBy: { startsAt: 'asc' },
  });
}
