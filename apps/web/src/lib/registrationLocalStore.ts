export type LocalRegistrationInput = {
  plotNumber: string;
  phone: string;
  email: string;
  requestedRole: string;
};
export type LocalRegistrationRecord = {
  id: string;
  plotNumber: string;
  requestedRole: string;
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  esiaVerifiedAt: string | null;
  approvalStatus: string;
  createdAt: string;
  phone: string;
  email: string;
  localOnly: true;
  deliveryStatus: 'local_demo';
  phoneCode: string;
  emailCode: string;
};
type IO = {
  read<T>(key: string): Promise<T | undefined>;
  write(key: string, value: unknown): Promise<void>;
  notify(collection: string): void;
};
const KEY = 'local-registration-requests';
const COLLECTION = 'registration-requests';
export function createLocalRegistrationStore(io: IO, options: { id?: () => string; code?: () => string; now?: () => Date } = {}) {
  const id = options.id ?? (() => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const code = options.code ?? (() => String(Math.floor(100000 + Math.random() * 900000)));
  const now = options.now ?? (() => new Date());
  const list = async () => (await io.read<LocalRegistrationRecord[]>(KEY)) ?? [];
  const save = async (input: LocalRegistrationInput) => {
    const rows = await list();
    const requestId = id();
    const phoneCode = code(), emailCode = code();
    const item: LocalRegistrationRecord = {
      id: requestId, plotNumber: input.plotNumber, requestedRole: input.requestedRole,
      emailVerifiedAt: null, phoneVerifiedAt: null, esiaVerifiedAt: null,
      approvalStatus: 'pending_approval', createdAt: now().toISOString(),
      phone: input.phone, email: input.email, localOnly: true, deliveryStatus: 'local_demo', phoneCode, emailCode,
    };
    await io.write(KEY, [item, ...rows]);
    io.notify(COLLECTION);
    return { requestId, phoneCode, emailCode };
  };
  const verify = async (requestId: string, channel: 'phone'|'email', value: string) => {
    const rows = await list();
    let matched = false;
    const next = rows.map(item => {
      if (item.id !== requestId) return item;
      const expected = channel === 'phone' ? item.phoneCode : item.emailCode;
      if (expected !== value || item.approvalStatus !== 'pending_approval') return item;
      matched = true;
      return { ...item, [channel === 'phone' ? 'phoneVerifiedAt' : 'emailVerifiedAt']: now().toISOString() };
    });
    if (matched) { await io.write(KEY, next); io.notify(COLLECTION); }
    return matched;
  };
  const decide = async (requestId: string, decision: 'approve'|'reject') => {
    const rows = await list();
    let found = false;
    const next = rows.map(item => {
      if (item.id !== requestId || item.approvalStatus !== 'pending_approval') return item;
      if (decision === 'approve' && (!item.emailVerifiedAt || !item.phoneVerifiedAt)) throw new Error('REGISTRATION_CONTACTS_NOT_VERIFIED');
      found = true;
      return { ...item, approvalStatus: decision === 'approve' ? 'approved' : 'rejected' };
    });
    if (found) { await io.write(KEY, next); io.notify(COLLECTION); }
    return { approvalStatus: decision === 'approve' ? 'approved' : 'rejected', found };
  };
  return { list, save, verify, decide };
}
