export const SPK_REQUISITES = {
  fullName: 'Садоводческий потребительский кооператив «Хорошово-1»',
  shortName: 'СПК «Хорошово-1»',
  inn: '7720352009',
  kpp: '772401001',
  ogrn: '1167746829579',
  parentMassifCadastral: '50:34:0010510:677',
  baseAreaSotka: 12,
  phone: '+7 977 828 50 15',
} as const;

export const UNVERIFIED_EMPTY_PLOTS_COUNT = 16;

export const PLOT_LEGAL_STATUSES = [
  'UNKNOWN',
  'OWNERSHIP',
  'LEASE',
  'USER_WITHOUT_RIGHT',
] as const;

export type PlotLegalStatus = (typeof PLOT_LEGAL_STATUSES)[number];
