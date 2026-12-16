import { PrismaClient, Prisma, RoleCode, PlotStatus, ChargeCategory } from '@prisma/client';
import bcrypt from 'bcryptjs';
import {SITE_CONTENT} from '../../../apps/web/src/data/siteContent.js';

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
  // Номера 1–16 условные; перед боевым запуском заменить их фактическими номерами пустых участков по плану территории. Участки остаются UNVERIFIED: PlotTenure и собственники автоматически не создаются.
  for (let number = 1; number <= 16; number += 1) {
    await prisma.plot.upsert({
      where: { plotNumber: String(number) },
      create: {
        plotNumber: String(number),
        status: PlotStatus.UNVERIFIED,
      },
      update: {},
    });
  }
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

async function seedFirstAdmin(): Promise<void> {
  const phone = process.env.SEED_ADMIN_PHONE?.trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!phone || !password) {
    console.info('SEED_ADMIN_PHONE/SEED_ADMIN_PASSWORD not both set; skipping first ADMIN account.');
    return;
  }
  if (password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must contain at least 12 characters.');

  await prisma.$transaction(async (tx) => {
    const existingAdmin = await tx.userRole.findFirst({ where: { role: RoleCode.ADMIN }, select: { userId: true } });
    if (existingAdmin) return;

    const existingUser = await tx.user.findUnique({ where: { phone } });
    const user = existingUser ?? await tx.user.create({
      data: {
        phone,
        fullName: 'Первый администратор',
        passwordHash: await bcrypt.hash(password, 12),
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

async function seedPublicLanding():Promise<void>{const rows:Array<{section:string;content:Prisma.InputJsonValue}>=[
{section:'infrastructure',content:{items:SITE_CONTENT.infrastructure}},{section:'accessPoints',content:{items:SITE_CONTENT.accessPoints}},{section:'announcements',content:{items:[]}},
{section:'messengerLinks',content:{items:SITE_CONTENT.messengerLinks}},{section:'membershipBudget',content:{lines:SITE_CONTENT.budget,totals:SITE_CONTENT.budgetTotals,period:SITE_CONTENT.budgetPeriod}},
{section:'targetBudget',content:{lines:SITE_CONTENT.targetBudget,totals:SITE_CONTENT.budgetTotals,period:SITE_CONTENT.budgetPeriod}},
{section:'agendaProjects',content:{items:SITE_CONTENT.meetings.map(x=>({title:x.title,body:x.points.join('\\n'),date:x.date,quorum:x.quorum}))}},
{section:'budgetApproval',content:{approved:false,protocolDate:null,protocolNumber:null}},{section:'accountingSummary',content:{rows:SITE_CONTENT.accountingSummaryGirBo}},
{section:'financialNotes',content:{note:SITE_CONTENT.accountingNote}},{section:'revisionNotes',content:{items:[]}}];
for(const row of rows)await prisma.publicLandingSection.upsert({where:{section:row.section},create:row,update:{}});}
async function main(): Promise<void> {
  await seedTariffs();
  await seedPlots();
  await seedChatChannels();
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
