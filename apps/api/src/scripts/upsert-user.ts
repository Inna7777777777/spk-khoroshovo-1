import { PrismaClient } from '@spk/db';
import { ROLE_CODES, type RoleCode } from '@spk/permissions';

async function bcryptHash(value: string, rounds = 12): Promise<string> {
  const mod = await import('bcryptjs');
  const hash = mod.hash ?? mod.default?.hash;
  if (typeof hash !== 'function') throw new Error('bcryptjs.hash is unavailable');
  return hash(value, rounds);
}

const phone = process.env.USER_PHONE;
const password = process.env.USER_PASSWORD;
const requestedRole = process.env.USER_ROLE;

function fail(message: string): never {
  process.stderr.write(message + '\n');
  process.exit(1);
}

if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone)) {
  fail('USER_PHONE must be a valid international phone number, e.g. +79991234567.');
}
if (!password || password.length < 12 || password.length > 128) {
  fail('USER_PASSWORD must contain between 12 and 128 characters.');
}
if (!requestedRole || !ROLE_CODES.includes(requestedRole as RoleCode)) {
  fail(`USER_ROLE must be one of: ${ROLE_CODES.join(', ')}.`);
}

const role = requestedRole as RoleCode;
const passwordHash = await bcryptHash(password, 12);
const prisma = new PrismaClient();

try {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { phone },
      create: {
        phone,
        fullName: `Пользователь ${phone}`,
        passwordHash,
        activeRole: role,
      },
      update: {
        passwordHash,
        activeRole: role,
      },
      select: { id: true },
    });

    await tx.userRole.upsert({
      where: { userId_role: { userId: user.id, role } },
      create: { userId: user.id, role },
      update: {},
    });
  });

  process.stdout.write('Учётная запись создана или обновлена.\n');
} catch {
  // Never print input values, hashes, or database error details.
  process.stderr.write('Не удалось создать или обновить учётную запись.\n');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
