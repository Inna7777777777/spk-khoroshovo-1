import { PrismaClient, Prisma, RoleCode, PlotStatus, ChargeCategory } from '@prisma/client';
import { readFile } from 'node:fs/promises';

async function bcryptHash(value: string, rounds = 12): Promise<string> {
  const mod = await import('bcryptjs');
  const hash = mod.hash ?? mod.default?.hash;
  if (typeof hash !== 'function') throw new Error('bcryptjs.hash is unavailable');
  return hash(value, rounds);
}

const prisma = new PrismaClient();
// Stable technical baseline date: the protocol reference identifies the 2016 decision, but the exact effective day is not encoded in the supplied schema.
const EFFECTIVE_FROM = new Date('2016-01-01T00:00:00.000Z');
const PROTOCOL = 'Устав СПК «Хорошово-1», Протокол № 2016-1';
const ASSEMBLY_DECISION_NOTE = PROTOCOL + '; сумма не закреплена Уставом — заполнить решением общего собрания';
const ZERO = new Prisma.Decimal('0.00');

const tariffs: Array<{
  category: ChargeCategory;
  amountRub: Prisma.Decimal;
  baseSotka: Prisma.Decimal;
  dueDayNextMonth: number | null;
  graceMonths: number;
  dailyPenaltyRate: Prisma.Decimal;
  maxPenaltyRatio: Prisma.Decimal | null;
}> = [
  { category: ChargeCategory.ENTRANCE_FEE, amountRub: new Prisma.Decimal('1000.00'), baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: null, graceMonths: 0, dailyPenaltyRate: ZERO, maxPenaltyRatio: null },
  { category: ChargeCategory.RESERVE_FUND, amountRub: ZERO, baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: null, graceMonths: 0, dailyPenaltyRate: ZERO, maxPenaltyRatio: null },
  { category: ChargeCategory.MEMBERSHIP_FEE, amountRub: ZERO, baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: 10, graceMonths: 2, dailyPenaltyRate: new Prisma.Decimal('0.0010'), maxPenaltyRatio: new Prisma.Decimal('1.00') },
  { category: ChargeCategory.ELECTRICITY, amountRub: ZERO, baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: 15, graceMonths: 0, dailyPenaltyRate: ZERO, maxPenaltyRatio: null },
  { category: ChargeCategory.INFRASTRUCTURE_USE, amountRub: ZERO, baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: null, graceMonths: 0, dailyPenaltyRate: ZERO, maxPenaltyRatio: null },
  { category: ChargeCategory.ADDITIONAL_FEE, amountRub: ZERO, baseSotka: new Prisma.Decimal('12.00'), dueDayNextMonth: null, graceMonths: 0, dailyPenaltyRate: ZERO, maxPenaltyRatio: null },
];

const allRoles = Object.values(RoleCode);
const chatChannels: Array<{ slug: string; title: string; allowedRoles: RoleCode[] }> = [
  { slug: 'general', title: 'Общий канал', allowedRoles: allRoles },
  { slug: 'members', title: 'Члены СПК', allowedRoles: [RoleCode.ADMIN, RoleCode.CHAIRMAN, RoleCode.BOARD, RoleCode.ACCOUNTANT, RoleCode.AUDITOR, RoleCode.GARDENER_MEMBER] },
  { slug: 'board', title: 'Правление и ревизионная комиссия', allowedRoles: [RoleCode.ADMIN, RoleCode.CHAIRMAN, RoleCode.BOARD, RoleCode.AUDITOR] },
  { slug: 'accounting', title: 'Бухгалтерия', allowedRoles: [RoleCode.ADMIN, RoleCode.CHAIRMAN, RoleCode.ACCOUNTANT, RoleCode.AUDITOR] },
];

async function seedTariffs(): Promise<void> {
  for (const tariff of tariffs) {
    const existing = await prisma.tariffVersion.findFirst({
      where: { category: tariff.category, effectiveFrom: EFFECTIVE_FROM, protocolRef: { startsWith: PROTOCOL } },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.tariffVersion.create({
      data: {
        ...tariff,
        effectiveFrom: EFFECTIVE_FROM,
        protocolRef: tariff.category === ChargeCategory.ENTRANCE_FEE ? PROTOCOL : ASSEMBLY_DECISION_NOTE,
        maxPenaltyDays: null,
      },
    });
  }
}

async function seedPlots(): Promise<void> {
  // Never invent plot numbers. The production registry must be imported from
  // a verified source; keep existing records untouched and create no synthetic
  // UNVERIFIED plots during routine seeding.
  console.info('Skipping synthetic plot seed; import only verified plot identifiers.');
}

async function seedChatChannels(): Promise<void> {
  for (const channel of chatChannels) {
    await prisma.chatChannel.upsert({
      where: { slug: channel.slug },
      create: channel,
      update: {},
    });
  }
}

async function seedConsentOperatorProfile(): Promise<void> {
  // КПП is not yet represented in ConsentOperatorProfile; adding it requires a reviewed DB migration.
  await prisma.consentOperatorProfile.upsert({
    where: { operatorKind: 'SPK' },
    create: {
      operatorKind: 'SPK',
      legalName: 'Садоводческий потребительский кооператив «Хорошово-1»',
      inn: '7720352009',
      ogrn: '1167746829579',
      address: '115408, г. Москва, ул. Борисовские Пруды, д. 46, к. 2, кв. 295',
      contact: 'spk.horoshovo-1@yandex.ru',
      responsible: 'Председатель правления Ляхова Анастасия Михайловна',
      responsibleBasis: 'Реквизиты документа о назначении ответственного требуют документального подтверждения оператором',
      policyVersion: '2026-12-v1',
      policyUrl: '/privacy',
      status: 'DRAFT',
    },
    // Preserve an already configured production profile; seeding must never overwrite operator edits.
    update: {},
  });
}

async function seedFirstAdmin(): Promise<void> {
  const phone = process.env.SEED_ADMIN_PHONE?.trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!phone || !password) {
    console.info('SEED_ADMIN_PHONE/SEED_ADMIN_PASSWORD not both set; skipping first ADMIN account.');
    return;
  }
  if (password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must contain at least 12 characters.');

  await prisma.$transaction(async (tx) => {
    const existingUser = await tx.user.findUnique({ where: { phone } });
    const user = existingUser ?? await tx.user.create({
      data: {
        phone,
        fullName: 'Первый администратор',
        passwordHash: await bcryptHash(password, 12),
        activeRole: RoleCode.ADMIN,
      },
    });
    await tx.userRole.upsert({
      where: { userId_role: { userId: user.id, role: RoleCode.ADMIN } },
      create: { userId: user.id, role: RoleCode.ADMIN },
      update: {},
    });
  });
}

type PublicSeedLanding = {
  accountingSummaryGirBo: Prisma.InputJsonValue;
  accountingNote: string;
};
type PublicSeedMeeting = { title: string; points: string[]; date: string; quorum: string };

async function readPublicJson<T>(fileName: string): Promise<T> {
  const fileUrl = new URL('../../../apps/web/public/data/' + fileName, import.meta.url);
  return JSON.parse(await readFile(fileUrl, 'utf8')) as T;
}

async function seedPublicLanding(): Promise<void> {
  // Public JSON is the single source of truth for both the landing page and initial DB content.
  const [landing, infrastructure, accessPoints, messengerLinks, meetings] = await Promise.all([
    readPublicJson<PublicSeedLanding>('landing.json'),
    readPublicJson<Prisma.InputJsonValue[]>('infrastructure.json'),
    readPublicJson<Prisma.InputJsonValue[]>('access-points.json'),
    readPublicJson<Prisma.InputJsonValue[]>('messengers.json'),
    readPublicJson<PublicSeedMeeting[]>('meetings.json'),
  ]);
  const rows: Array<{ section: string; content: Prisma.InputJsonValue }> = [
    { section: 'infrastructure', content: { items: infrastructure } },
    { section: 'accessPoints', content: { items: accessPoints } },
    { section: 'announcements', content: { items: [] } },
    { section: 'messengerLinks', content: { items: messengerLinks } },
    { section: 'membershipBudget', content: { lines: [], periods: {} } },
    { section: 'targetBudget', content: { lines: [], periods: {} } },
    { section: 'agendaProjects', content: { items: meetings.map(item => ({ title: item.title, body: item.points.join('\\n'), date: item.date, quorum: item.quorum })) } },
    { section: 'budgetApproval', content: { approved: false, protocolDate: null, protocolNumber: null } },
    { section: 'accountingSummary', content: { rows: landing.accountingSummaryGirBo } },
    { section: 'financialNotes', content: { note: landing.accountingNote } },
    { section: 'revisionNotes', content: { items: [] } },
  ];
  for (const row of rows) {
    const existing = await prisma.publicLandingSection.findUnique({ where: { section: row.section }, select: { content: true } });
    if (!existing) {
      await prisma.publicLandingSection.create({ data: row });
    } else if (row.section === 'membershipBudget' || row.section === 'targetBudget') {
      const stored = existing.content && typeof existing.content === 'object' && !Array.isArray(existing.content) ? existing.content as Record<string, unknown> : {};
      if (!stored.periods || typeof stored.periods !== 'object' || Array.isArray(stored.periods)) {
        await prisma.publicLandingSection.update({ where: { section: row.section }, data: { content: { lines: [], periods: {} } } });
      }
    }
  }
}
async function main(): Promise<void> {
  await seedTariffs();
  await seedPlots();
  await seedChatChannels();
  await seedConsentOperatorProfile();
  await seedPublicLanding();
  await seedFirstAdmin();
  console.info('SPK initial database seed completed.');
}

main()
  .catch((error: unknown) => {
    console.error('SPK database seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
