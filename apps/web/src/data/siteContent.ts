// Ручное публичное наполнение: вносите только подтверждённые сведения и суммы.
export type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';

export interface InfrastructureItem {
  id: string;
  title: string;
  status: NetworkStatus;
  stateLabel: string;
  detail: string;
}

export interface BudgetLine {
  id: string;
  label: string;
  planRub: number | null;
  spentRub: number | null;
  note?: string;
}

export interface MeetingItem {
  id: string;
  date: string;
  title: string;
  quorum: string;
  points: string[];
}

export interface TerritoryPoint {
  id: string;
  name: string;
  detail: string;
}

export interface LocalHelper {
  id: string;
  role: string;
  contact: string;
  note: string;
}

export const SITE_CONTENT = {
  organization: 'СПК «ХОРОШОВО-1»',
  location: 'Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово',
  budgetPeriod: '2026 год',
  infrastructure: [
    {
      id: 'power',
      title: 'Электросети',
      status: 'pending',
      stateLabel: 'Укажите актуальный статус',
      detail: 'Например: штатный режим, КТП и линии 0,4 кВ',
    },
    {
      id: 'water',
      title: 'Водопровод',
      status: 'pending',
      stateLabel: 'Укажите актуальный статус',
      detail: 'Например: зимняя консервация или подача по графику',
    },
    {
      id: 'roads',
      title: 'Въезд и проезды',
      status: 'pending',
      stateLabel: 'Укажите актуальный статус',
      detail: 'Подъезды со стороны с. Чанки и с. Нижнее Хорошово',
    },
  ] satisfies InfrastructureItem[],
  budget: [
    { id: 'roads', label: 'Дороги и зимняя расчистка', planRub: null, spentRub: null },
    { id: 'power', label: 'Обслуживание электросетей и освещения', planRub: null, spentRub: null },
    { id: 'waste', label: 'Вывоз ТКО и содержание площадки', planRub: null, spentRub: null },
    { id: 'security', label: 'Охрана, ворота и видеонаблюдение', planRub: null, spentRub: null },
  ] satisfies BudgetLine[],
  meetings: [] as MeetingItem[],
  territoryPoints: [
    {
      id: 'entrance-chanki',
      name: 'Въезд со стороны с. Чанки',
      detail: 'Ворота и информационный стенд',
    },
    {
      id: 'road-khoroshovo',
      name: 'Проезд к с. Нижнее Хорошово',
      detail: 'Освещение и разъезд',
    },
  ] satisfies TerritoryPoint[],
  localHelpers: [] as LocalHelper[],
};
