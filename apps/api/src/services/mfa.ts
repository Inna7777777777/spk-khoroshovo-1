import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Prisma, PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { validateLoginPassword } from '../middleware/session.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const normalizeRecovery = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
function encryptionKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY?.trim() ?? '';
  if (raw) {
    const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('MFA_ENCRYPTION_KEY_MISSING_OR_INVALID');
    return key;
  }
  // Transitional fallback: derive a purpose-specific key from the existing high-entropy JWT secret.
  // A dedicated MFA_ENCRYPTION_KEY is preferred and must be kept stable across deployments.
  const jwtSecret = process.env.JWT_SECRET ?? '';
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) throw new Error('MFA_ENCRYPTION_KEY_MISSING_OR_INVALID');
  return createHmac('sha256', jwtSecret).update('spk-mfa-totp-encryption-v1').digest();
}
function encodeBase32(input: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, output = '';
  for (const byte of input) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}
function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const bytes: number[] = [];
  for (const char of input.toUpperCase().replace(/=+$/,'').replace(/\s/g,'')) {
    const index = alphabet.indexOf(char); if (index < 0) throw new Error('MFA_SECRET_INVALID');
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function encryptSecret(secret: string): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
function decryptSecret(value: string): string {
  const [ivPart, tagPart, dataPart] = value.split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('MFA_SECRET_INVALID');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivPart,'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart,'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataPart,'base64url')),decipher.final()]).toString('utf8');
}
function matchedTotpStep(secret: string, code: string, now = Date.now()): bigint | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = BigInt(Math.floor(now / 30_000));
  const key = decodeBase32(secret);
  for (const delta of [-1n, 0n, 1n]) {
    const step = current + delta; if (step < 0n) continue;
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(step);
    const digest = createHmac('sha1', key).update(counter).digest();
    const offset = digest[digest.length - 1]! & 15;
    const binary = ((digest[offset]! & 127) << 24) | ((digest[offset + 1]! & 255) << 16) | ((digest[offset + 2]! & 255) << 8) | (digest[offset + 3]! & 255);
    const expected = String(binary % 1_000_000).padStart(6,'0');
    const left = Buffer.from(expected), right = Buffer.from(code);
    if (left.length === right.length && timingSafeEqual(left,right)) return step;
  }
  return null;
}
function newRecoveryCodes(): string[] {
  return Array.from({length:10},()=>{const raw=randomBytes(8).toString('hex').toUpperCase();return raw.slice(0,8)+'-'+raw.slice(8);});
}
function recoveryHash(code: string): string { return sha(normalizeRecovery(code)); }

export async function consumeMfaRecoveryCode(
  tx: Prisma.TransactionClient,
  userId: string,
  code: string,
  consumedAt = new Date(),
): Promise<boolean> {
  const result = await tx.mfaRecoveryCode.updateMany({
    where: { userId, codeHash: recoveryHash(code), consumedAt: null },
    data: { consumedAt },
  });
  return result.count === 1;
}

export async function consumeMfaTotpStep(
  tx: Prisma.TransactionClient,
  userId: string,
  currentStep: bigint | null,
  nextStep: bigint,
): Promise<boolean> {
  const result = await tx.user.updateMany({
    where: { id: userId, totpLastUsedStep: currentStep },
    data: { totpLastUsedStep: nextStep },
  });
  return result.count === 1;
}

export async function activateMfaSetup(
  tx: Prisma.TransactionClient,
  userId: string,
  encryptedSecret: string,
  firstStep: bigint,
): Promise<boolean> {
  const result = await tx.user.updateMany({
    where: { id: userId, totpSecret: encryptedSecret, totpEnabled: false, totpLastUsedStep: null },
    data: { totpEnabled: true, totpLastUsedStep: firstStep },
  });
  return result.count === 1;
}

export async function mfaStatus(db: PrismaClient, userId: string) {
  const user = await db.user.findUnique({where:{id:userId},select:{totpEnabled:true}});
  if (!user) throw new Error('USER_NOT_FOUND');
  const recoveryCodesRemaining = await db.mfaRecoveryCode.count({where:{userId,consumedAt:null}});
  return {enabled:user.totpEnabled,recoveryCodesRemaining};
}

export async function beginMfaSetup(db: PrismaClient, userId: string, password: string) {
  const user = await db.user.findUnique({where:{id:userId},select:{email:true,phone:true,passwordHash:true,totpEnabled:true}});
  if (!user) throw new Error('USER_NOT_FOUND');
  if (user.totpEnabled) throw new Error('MFA_ALREADY_ENABLED');
  if (!await validateLoginPassword(password,user.passwordHash)) throw new Error('INVALID_CREDENTIALS');
  const secret = encodeBase32(randomBytes(20));
  const encrypted = encryptSecret(secret);
  await db.user.update({where:{id:userId},data:{totpSecret:encrypted,totpEnabled:false,totpLastUsedStep:null}});
  const label = user.email || user.phone;
  const issuer = 'СПК Хорошово-1';
  const otpauthUrl = 'otpauth://totp/'+encodeURIComponent(issuer+':'+label)+'?secret='+secret+'&issuer='+encodeURIComponent(issuer)+'&algorithm=SHA1&digits=6&period=30';
  await appendAuditLog(db,{actorId:userId,action:'MFA_SETUP_STARTED',entity:'User',entityId:userId});
  return {secret,otpauthUrl,algorithm:'TOTP',digits:6,periodSeconds:30};
}

export async function confirmMfaSetup(db: PrismaClient,userId:string,code:string,ip?:string) {
  const user=await db.user.findUnique({where:{id:userId},select:{totpSecret:true,totpEnabled:true}});
  if(!user?.totpSecret)throw new Error('MFA_SETUP_NOT_STARTED');
  if(user.totpEnabled)throw new Error('MFA_ALREADY_ENABLED');
  const secret=decryptSecret(user.totpSecret);
  const step=matchedTotpStep(secret,code);
  if(step===null)throw new Error('MFA_CODE_INVALID');
  const recoveryCodes=newRecoveryCodes();
  await db.$transaction(async tx=>{
    const activated=await activateMfaSetup(tx,userId,user.totpSecret!,step);
    if(!activated)throw new Error('MFA_SETUP_ALREADY_CONFIRMED');
    await tx.mfaRecoveryCode.deleteMany({where:{userId}});
    await tx.mfaRecoveryCode.createMany({data:recoveryCodes.map(code=>({userId,codeHash:recoveryHash(code)}))});
    await appendAuditLog(tx,{actorId:userId,action:'MFA_ENABLED',entity:'User',entityId:userId,meta:{recoveryCodesIssued:recoveryCodes.length},ip});
  });
  return {enabled:true,recoveryCodes};
}

export async function disableMfa(db:PrismaClient,userId:string,password:string,code:string,ip?:string) {
  const user=await db.user.findUnique({where:{id:userId},select:{passwordHash:true,totpSecret:true,totpEnabled:true,totpLastUsedStep:true}});
  if(!user?.totpEnabled||!user.totpSecret)throw new Error('MFA_NOT_ENABLED');
  if(!await validateLoginPassword(password,user.passwordHash))throw new Error('INVALID_CREDENTIALS');
  const step=matchedTotpStep(decryptSecret(user.totpSecret),code);
  let usedRecoveryCode=false;
  await db.$transaction(async tx=>{
    if(step===null){
      usedRecoveryCode=await consumeMfaRecoveryCode(tx,userId,code);
      if(!usedRecoveryCode)throw new Error('MFA_CODE_INVALID');
    }else{
      if(user.totpLastUsedStep!==null&&step<=user.totpLastUsedStep)throw new Error('MFA_CODE_ALREADY_USED');
      const advanced=await consumeMfaTotpStep(tx,userId,user.totpLastUsedStep,step);
      if(!advanced)throw new Error('MFA_CODE_ALREADY_USED');
    }
    await tx.user.update({where:{id:userId},data:{totpEnabled:false,totpSecret:null,totpLastUsedStep:null}});
    await tx.mfaRecoveryCode.deleteMany({where:{userId}});
    await appendAuditLog(tx,{actorId:userId,action:'MFA_DISABLED',entity:'User',entityId:userId,meta:{usedRecoveryCode},ip});
  });
  return {enabled:false};
}

export async function createMfaLoginChallenge(db:PrismaClient,userId:string) {
  const token=randomBytes(32).toString('base64url');
  await db.mfaLoginChallenge.create({data:{userId,challengeHash:sha(token),expiresAt:new Date(Date.now()+5*60_000)}});
  return token;
}

export async function verifyMfaLoginChallenge(db:PrismaClient,token:string,code:string,ip?:string) {
  if(!token||token.length>128||!code||code.length>32)throw new Error('MFA_CHALLENGE_INVALID');
  const found=await db.mfaLoginChallenge.findUnique({where:{challengeHash:sha(token)},select:{id:true}});
  if(!found)throw new Error('MFA_CHALLENGE_INVALID');
  const outcome=await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT "id" FROM "MfaLoginChallenge" WHERE "id" = ${found.id} FOR UPDATE`;
    const challenge=await tx.mfaLoginChallenge.findUnique({where:{id:found.id}});
    if(!challenge||challenge.consumedAt||challenge.expiresAt<=new Date()||challenge.attempts>=5)return {error:'MFA_CHALLENGE_EXPIRED_OR_LOCKED' as const};
    const user=await tx.user.findUnique({where:{id:challenge.userId},select:{id:true,activeRole:true,roles:{select:{role:true},orderBy:{assignedAt:'asc'}},totpEnabled:true,totpSecret:true,totpLastUsedStep:true}});
    if(!user||!user.totpEnabled||!user.totpSecret)return {error:'MFA_NOT_ENABLED' as const};
    const step=matchedTotpStep(decryptSecret(user.totpSecret),code);
    let usedRecoveryCode=false;
    if(step===null){
      usedRecoveryCode=await consumeMfaRecoveryCode(tx,user.id,code);
      if(!usedRecoveryCode){
        const attempts=challenge.attempts+1;
        await tx.mfaLoginChallenge.update({where:{id:challenge.id},data:{attempts,...(attempts>=5?{consumedAt:new Date()}:{})}});
        await appendAuditLog(tx,{actorId:user.id,action:'MFA_LOGIN_FAILED',entity:'User',entityId:user.id,meta:{attempts},ip});
        return {error:'MFA_CODE_INVALID' as const};
      }
    }else{
      if(user.totpLastUsedStep!==null&&step<=user.totpLastUsedStep){
        const attempts=challenge.attempts+1;
        await tx.mfaLoginChallenge.update({where:{id:challenge.id},data:{attempts,...(attempts>=5?{consumedAt:new Date()}:{})}});
        await appendAuditLog(tx,{actorId:user.id,action:'MFA_LOGIN_REPLAY_REJECTED',entity:'User',entityId:user.id,meta:{attempts},ip});
        return {error:'MFA_CODE_ALREADY_USED' as const};
      }
      const advanced=await consumeMfaTotpStep(tx,user.id,user.totpLastUsedStep,step);
      if(!advanced){
        const attempts=challenge.attempts+1;
        await tx.mfaLoginChallenge.update({where:{id:challenge.id},data:{attempts,...(attempts>=5?{consumedAt:new Date()}:{})}});
        await appendAuditLog(tx,{actorId:user.id,action:'MFA_LOGIN_REPLAY_REJECTED',entity:'User',entityId:user.id,meta:{attempts},ip});
        return {error:'MFA_CODE_ALREADY_USED' as const};
      }
    }
    await tx.mfaLoginChallenge.update({where:{id:challenge.id},data:{consumedAt:new Date()}});
    await appendAuditLog(tx,{actorId:user.id,action:'MFA_LOGIN_VERIFIED',entity:'User',entityId:user.id,meta:{usedRecoveryCode},ip});
    return {result:{userId:user.id,activeRole:user.activeRole,roles:user.roles.map(item=>item.role)}};
  });
  if('error' in outcome)throw new Error(outcome.error);
  return outcome.result;
}
