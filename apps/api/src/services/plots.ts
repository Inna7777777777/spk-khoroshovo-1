import type { PrismaClient } from '@spk/db';

export async function listPlots(db: PrismaClient) {
  // Never infer ownership from a missing owner record. Unverified plots remain unassigned.
  return db.plot.findMany({
    select: {
      id: true,
      plotNumber: true,
      areaSotka: true,
      cadastralNumber: true,
      status: true,
      tenures: {
        where: { validTo: null },
        select: { userId: true, rightKind: true, docRef: true, validFrom: true },
      },
    },
    orderBy: { plotNumber: 'asc' },
  });
}
