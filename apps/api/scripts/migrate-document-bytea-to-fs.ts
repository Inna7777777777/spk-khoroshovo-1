import { createHash } from 'node:crypto';
import { PrismaClient } from '@spk/db';
import { buildDocumentStoragePath, readStoredDocument, writeStoredDocument } from '../src/services/document-storage.js';

const prisma = new PrismaClient();

async function main() {
  const driver = (process.env.STORAGE_DRIVER ?? 'fs').trim().toLowerCase();
  if (driver !== 'fs') throw new Error('Set STORAGE_DRIVER=fs before migrating BYTEA documents.');
  let migrated = 0, skipped = 0, verified = 0;
  const versions = await prisma.documentVersion.findMany({
    where: { content: { not: null } },
    include: { document: { select: { documentYear: true, category: true, plotNumber: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  for (const version of versions) {
    if (version.storagePath) {
      const existing = await readStoredDocument(version.storagePath);
      const hash = createHash('sha256').update(existing).digest('hex');
      if (hash !== version.sha256 || (version.sizeBytes !== null && existing.length !== version.sizeBytes)) {
        throw new Error(`Existing file failed integrity check: ${version.id}`);
      }
      verified++;
      continue;
    }
    if (!version.content || !version.fileName || !version.sha256) { skipped++; continue; }
    const bytes = Buffer.from(version.content);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== version.sha256 || (version.sizeBytes !== null && bytes.length !== version.sizeBytes)) {
      throw new Error(`BYTEA integrity check failed: ${version.id}`);
    }
    const relativePath = buildDocumentStoragePath({
      documentYear: version.document.documentYear, category: version.document.category,
      plotNumber: version.document.plotNumber, versionId: version.id,
      versionNo: version.versionNo, fileName: version.fileName,
    });
    try {
      await writeStoredDocument(relativePath, bytes);
    } catch (error) {
      // If the target already exists, accept it only after a full hash check.
      const existing = await readStoredDocument(relativePath).catch(() => null);
      if (!existing || createHash('sha256').update(existing).digest('hex') !== hash) throw error;
    }
    const disk = await readStoredDocument(relativePath);
    if (disk.length !== bytes.length || createHash('sha256').update(disk).digest('hex') !== hash) {
      throw new Error(`Filesystem verification failed: ${version.id}`);
    }
    await prisma.documentVersion.update({
      where: { id: version.id },
      data: { storagePath: relativePath, s3Key: 'fs:' + relativePath },
    });
    // BYTEA content is deliberately retained until a separately approved cleanup.
    migrated++;
    console.log(`MIGRATED ${version.id} ${relativePath} sha256=${hash}`);
  }
  console.log(JSON.stringify({ total: versions.length, migrated, verified, skipped, sourceByteaRetained: true }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
