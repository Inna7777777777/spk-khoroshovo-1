import { PrismaClient } from '@spk/db';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const prisma = new PrismaClient();
const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/public/data');
const privateKey = /^(?:phone|email|fullName|passwordHash|password|userId|authorId|memberId|ownerId|plotNumber|cadastralNumber|ip|ipAddress|phoneNumber|mobile|contact|contacts|totpSecret|author|user|owner|member)$/i;

function anonymise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(anonymise);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !privateKey.test(key))
    .map(([key, item]) => [key, anonymise(item)]));
}
async function writeJson(file: string, value: unknown) {
  await writeFile(resolve(outputDir, file), JSON.stringify(anonymise(value), null, 2) + '\n', 'utf8');
}
async function existing(file: string): Promise<any> {
  try { return JSON.parse(await readFile(resolve(outputDir, file), 'utf8')); } catch { return null; }
}
function items(content: unknown): unknown[] {
  if (Array.isArray(content)) return content;
  if (content && typeof content === 'object' && Array.isArray((content as {items?:unknown[]}).items)) return (content as {items:unknown[]}).items;
  return [];
}

try {
  const sections = await prisma.publicLandingSection.findMany({ select: { section: true, content: true } });
  const byName = new Map(sections.map(section => [section.section, section.content]));
  const exports: Array<[string, string, (value: unknown) => unknown]> = [
    ['infrastructure', 'infrastructure.json', items],
    ['accessPoints', 'access-points.json', items],
    ['announcements', 'announcements.json', items],
    ['messengerLinks', 'messengers.json', items],
    ['membershipBudget', 'budget-membership.json', value => value && typeof value === 'object' && Array.isArray((value as any).lines) ? (value as any).lines : []],
    ['targetBudget', 'budget-target.json', value => value && typeof value === 'object' && Array.isArray((value as any).lines) ? (value as any).lines : []],
    ['meetings', 'meetings.json', items],
  ];
  for (const [section, file, select] of exports) {
    const value = byName.get(section);
    if (value !== undefined) await writeJson(file, select(value));
  }

  const publicDocs = items(byName.get('documents')).filter((entry: any) => entry && entry.isPublic === true);
  if (byName.has('documents')) {
    const landing = await existing('landing.json') ?? {};
    await writeJson('landing.json', { ...landing, documents: publicDocs });
  }

  // Не переписываем landing.json при отсутствии публичного раздела документов,
  // accountingSummary и financialNotes: это сохраняет примечания сверки ГИР БО.
  const meetingRows = await prisma.meeting.findMany({
    where: { startsAt: { gte: new Date() } },
    orderBy: { startsAt: 'asc' },
    take: 100,
    select: { id: true, title: true, startsAt: true, form: true },
  });
  if (meetingRows.length) {
    const previous = await existing('meetings.json');
    const oldRows = Array.isArray(previous) ? previous : [];
    const ids = new Set(meetingRows.map(meeting => meeting.id));
    const published = [
      ...meetingRows.map(meeting => ({
        ...(oldRows.find((row: any) => row?.id === meeting.id) ?? {}),
        id: meeting.id, title: meeting.title,
        date: meeting.startsAt.toISOString().slice(0, 10), form: meeting.form,
      })),
      ...oldRows.filter((row: any) => !ids.has(String(row?.id))),
    ];
    await writeJson('meetings.json', published);
  }
  console.log(`Public JSON export completed: ${exports.filter(([section]) => byName.has(section)).length} sections, ${publicDocs.length} public documents, ${meetingRows.length} upcoming meetings.`);
} finally {
  await prisma.$disconnect();
}
