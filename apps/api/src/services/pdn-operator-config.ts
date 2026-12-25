export type PdnConsentPurpose = { code: string; label: string };
export type PdnOperatorConfig = {
  name: string; inn: string; ogrn: string; address: string; contact: string;
  responsible: string; retention: string; processors: string; dataCategories: string; operations: string;
};

export function pdnOperatorConfig(env: NodeJS.ProcessEnv = process.env): PdnOperatorConfig {
  return {
    name: env.PDN_OPERATOR_NAME?.trim() ?? '',
    inn: env.PDN_OPERATOR_INN?.trim() ?? '',
    ogrn: env.PDN_OPERATOR_OGRN?.trim() ?? '',
    address: env.PDN_OPERATOR_ADDRESS?.trim() ?? '',
    contact: env.PDN_OPERATOR_CONTACT?.trim() ?? '',
    responsible: env.PDN_RESPONSIBLE?.trim() ?? '',
    retention: env.PDN_OPERATOR_RETENTION?.trim() ?? '',
    processors: env.PDN_PROCESSORS?.trim() ?? '',
    dataCategories: env.PDN_CONSENT_DATA_CATEGORIES?.trim() ?? '',
    operations: env.PDN_CONSENT_OPERATIONS?.trim() ?? '',
  };
}

export function pdnConsentPurposes(env: NodeJS.ProcessEnv = process.env): PdnConsentPurpose[] {
  try {
    const parsed: unknown = JSON.parse(env.PDN_CONSENT_PURPOSES_JSON ?? '');
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 10) return [];
    const valid = parsed.every(item => item && typeof item === 'object' &&
      typeof item.code === 'string' && /^[a-z][a-z0-9_]{1,63}$/.test(item.code.trim()) &&
      typeof item.label === 'string' && item.label.trim().length >= 3 && item.label.trim().length <= 300);
    if (!valid || new Set(parsed.map(item => item.code.trim())).size !== parsed.length) return [];
    return parsed.map(item => ({ code: item.code.trim(), label: item.label.trim() }));
  } catch { return []; }
}

export function pdnOperatorConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const config = pdnOperatorConfig(env);
  return Object.values(config).every(Boolean) &&
    /^\d{10}$/.test(config.inn) && /^\d{13}$/.test(config.ogrn) &&
    pdnConsentPurposes(env).length > 0;
}


export type ConsentOperatorProfileDefaults = {
  legalName: string; inn: string; ogrn: string; address: string; contact: string;
  responsible: string; responsibleBasis: string; policyVersion: string; policyUrl: string;
};

const SPK_CONSENT_OPERATOR_DEFAULTS: ConsentOperatorProfileDefaults = {
  legalName: 'САДОВОДЧЕСКИЙ ПОТРЕБИТЕЛЬСКИЙ КООПЕРАТИВ «ХОРОШОВО-1»',
  inn: '7720352009',
  ogrn: '1167746829579',
  address: '115408, г. Москва, м.о. Братеево, ул. Борисовские Пруды, д. 46, к. 2, кв. 295',
  contact: 'spk.horoshovo-1@yandex.ru',
  responsible: 'Ответственный за организацию обработки персональных данных не указан; требуется назначение оператором',
  responsibleBasis: 'Документ о назначении ответственного требует подтверждения оператором',
  policyVersion: '2026-12-v1',
  policyUrl: '/personal-data-policy.html',
};

/** Public registry details have safe fallbacks; personal appointments remain explicit. */
export function pdnConsentOperatorProfileDefaults(env: NodeJS.ProcessEnv = process.env): ConsentOperatorProfileDefaults {
  return {
    legalName: env.PDN_OPERATOR_NAME?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.legalName,
    inn: env.PDN_OPERATOR_INN?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.inn,
    ogrn: env.PDN_OPERATOR_OGRN?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.ogrn,
    address: env.PDN_OPERATOR_ADDRESS?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.address,
    contact: env.PDN_OPERATOR_CONTACT?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.contact,
    responsible: env.PDN_RESPONSIBLE?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.responsible,
    responsibleBasis: env.PDN_RESPONSIBLE_BASIS?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.responsibleBasis,
    policyVersion: env.PDN_OPERATOR_POLICY_VERSION?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.policyVersion,
    policyUrl: env.PDN_OPERATOR_POLICY_URL?.trim() || SPK_CONSENT_OPERATOR_DEFAULTS.policyUrl,
  };
}
