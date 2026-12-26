export type PdnConsentPurpose = { code: string; label: string };
export type PdnOperatorConfig = {
  name: string; inn: string; ogrn: string; address: string; contact: string;
  responsible: string; retention: string; processors: string; dataCategories: string; operations: string;
};

const SPK_PDN_DEFAULTS: PdnOperatorConfig = {
  name: 'Садоводческий потребительский кооператив «Хорошово-1»',
  inn: '7720352009',
  ogrn: '1167746829579',
  address: '115408, г. Москва, ул. Борисовские Пруды, д. 46, к. 2, кв. 295',
  contact: '+7 (915) 414-61-61',
  responsible: 'Ответственный за организацию обработки персональных данных не указан',
  retention: 'В течение срока членства или правообладания земельным участком в СПК «Хорошово-1» и 5 лет после прекращения правоотношений в соответствии с 217-ФЗ и 152-ФЗ',
  processors: 'Обработка осуществляется оператором СПК «Хорошово-1» с размещением баз данных на территории РФ (ООО «Яндекс.Облако»)',
  dataCategories: 'ФИО, номер телефона, email, номер и кадастровый номер участка, сведения о членстве и взносах',
  operations: 'Сбор, запись, систематизация, накопление, хранение, уточнение, использование, передача, обезличивание, блокирование, удаление, уничтожение',
};
const SPK_PDN_PURPOSES: PdnConsentPurpose[] = [
  { code: 'spk_members_registry', label: 'Ведение реестра членов СПК и правообладателей участков (217-ФЗ)' },
  { code: 'spk_contributions_accounting', label: 'Начисление и учет членских и целевых взносов' },
  { code: 'spk_member_notifications', label: 'Информирование о собраниях и работе кооператива' },
];

export function pdnOperatorConfig(env: NodeJS.ProcessEnv = process.env): PdnOperatorConfig {
  return {
    name: env.PDN_OPERATOR_NAME?.trim() || SPK_PDN_DEFAULTS.name,
    inn: env.PDN_OPERATOR_INN?.trim() || SPK_PDN_DEFAULTS.inn,
    ogrn: env.PDN_OPERATOR_OGRN?.trim() || SPK_PDN_DEFAULTS.ogrn,
    address: env.PDN_OPERATOR_ADDRESS?.trim() || SPK_PDN_DEFAULTS.address,
    contact: env.PDN_OPERATOR_CONTACT?.trim() || SPK_PDN_DEFAULTS.contact,
    responsible: env.PDN_RESPONSIBLE?.trim() || SPK_PDN_DEFAULTS.responsible,
    retention: env.PDN_OPERATOR_RETENTION?.trim() || SPK_PDN_DEFAULTS.retention,
    processors: env.PDN_PROCESSORS?.trim() || SPK_PDN_DEFAULTS.processors,
    dataCategories: env.PDN_CONSENT_DATA_CATEGORIES?.trim() || SPK_PDN_DEFAULTS.dataCategories,
    operations: env.PDN_CONSENT_OPERATIONS?.trim() || SPK_PDN_DEFAULTS.operations,
  };
}

export function pdnConsentPurposes(env: NodeJS.ProcessEnv = process.env): PdnConsentPurpose[] {
  const raw = env.PDN_CONSENT_PURPOSES_JSON?.trim();
  if (!raw) return SPK_PDN_PURPOSES.map(item => ({ ...item }));
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 10) return [];
    const values: PdnConsentPurpose[] = parsed.map((item, index) => {
      if (typeof item === 'string') return {
        code: SPK_PDN_PURPOSES[index]?.code ?? 'spk_custom_purpose_' + (index + 1),
        label: item.trim(),
      };
      if (item && typeof item === 'object' && 'label' in item && typeof item.label === 'string') {
        const code = 'code' in item && typeof item.code === 'string'
          ? item.code.trim()
          : SPK_PDN_PURPOSES[index]?.code ?? 'spk_custom_purpose_' + (index + 1);
        return { code, label: item.label.trim() };
      }
      return { code: '', label: '' };
    });
    const valid = values.every(item =>
      /^[a-z][a-z0-9_]{1,63}$/.test(item.code) &&
      item.label.length >= 3 && item.label.length <= 300);
    if (!valid || new Set(values.map(item => item.code)).size !== values.length) return [];
    return values;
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
  legalName: SPK_PDN_DEFAULTS.name,
  inn: SPK_PDN_DEFAULTS.inn,
  ogrn: SPK_PDN_DEFAULTS.ogrn,
  address: SPK_PDN_DEFAULTS.address,
  contact: SPK_PDN_DEFAULTS.contact,
  responsible: SPK_PDN_DEFAULTS.responsible,
  responsibleBasis: 'Реквизиты документа о назначении ответственного требуют документального подтверждения оператором',
  policyVersion: '2026-12-v1',
  policyUrl: '/privacy',
};

/** Public legal-entity details have defaults; the responsible appointment is not fabricated. */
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
