import type { PrismaClient } from '@spk/db';
import { hasPermission } from '@spk/permissions';
import type { AuthenticatedActor } from './authorization.js';

export async function listPlots(db: PrismaClient, actor: AuthenticatedActor) {
  if (hasPermission(actor.roles, 'plots:read_all')) {
    return db.plot.findMany({
      select: {
        id: true, plotNumber: true, areaSotka: true, cadastralNumber: true, status: true,
        tenures: { where: { validTo: null }, select: { userId: true, rightKind: true, docRef: true, validFrom: true } },
      },
      orderBy: { plotNumber: 'asc' },
    });
  }
  if (!hasPermission(actor.roles, 'plots:read_own')) throw new Error('FORBIDDEN:plots:read_own');
  return db.plot.findMany({
    where: { tenures: { some: { userId: actor.userId, validTo: null } } },
    select: {
      id: true, plotNumber: true, areaSotka: true, cadastralNumber: true, status: true,
      tenures: { where: { userId: actor.userId, validTo: null }, select: { userId: true, rightKind: true, docRef: true, validFrom: true } },
    },
    orderBy: { plotNumber: 'asc' },
  });
}
