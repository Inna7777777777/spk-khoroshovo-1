// Публичные данные СПК «ХОРОШОВО-1». Обновляйте только по подтверждённым документам.
export type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
export type PublicChannelId = 'max' | 'whatsapp' | 'vk' | 'telegram';

export interface InfrastructureItem { id: string; title: string; status: NetworkStatus; stateLabel: string; detail: string; }
export interface BudgetLine { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string; }
export interface MeetingItem { id: string; date: string; title: string; quorum: string; points: string[]; }
export interface TerritoryPoint { id: string; name: string; detail: string; }
export interface LocalHelper { id: string; role: string; contact: string; note: string; }
export interface MessengerLink { id: PublicChannelId; label: string; url: string | null; note: string; }
export interface AccountingYear { year: number; receivedRub: number; spentRub: number; cashEndRub: number; }

export const SITE_CONTENT = {
  organization: 'СПК «ХОРОШОВО-1»',
  legal: {
    fullName: 'Садоводческий потребительский кооператив «Хорошово-1»',
    ogrn: '1167746829579',
    registeredAt: '05.09.2016',
    inn: '7720352009',
    kpp: '772401001',
    okpo: '04404906',
    okved: '68.32.2',
    charterApprovedAt: '29.08.2016 (протокол № 2016-1)',
    cadastralArray: '50:34:0010510:677',
    planningOrder: 'Распоряжение Минстройкомплекса МО от 13.11.2015 № П09/2075',
  },
  location: 'Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово',
  territoryStats: {
    arrayAreaHa: 94.5,
    siteAreaHa: 47.96,
    commonLandSqm: 140_022,
    individualLandSqm: 339_600,
    plotAreaSqm: '1 200 ± 24 м²',
    plannedPlots: 283,
    ownedPlots: 273,
    unownedPlots: 10,
  },
  contributionsPolicy: {
    period: '2025–2026 гг. (12 мес.; проект ФЭО без заполненных даты и номера протокола утверждения)',
    membershipFeeMonthRub: 1_000,
    membershipFeeYearRub: 12_000,
    membershipDueDay: 'Ежемесячно, не позднее 10-го числа следующего месяца (п. 6.3 Устава)',
    targetFeeYearRub: 5_000,
    targetFeeDueDate: 'Единоразово, до 30.06.2025 (по тексту проекта ФЭО)',
    entranceFeeRub: 1_000,
    shareFeeRub: 200_000,
    reserveFundRule: '15% от паевого взноса (п. 5.8 Устава)',
    electricityDueDay: 'Ежемесячно до 15-го числа следующего месяца (п. 6.5 Устава)',
  },
  messengerLinks: [
    { id: 'max', label: 'MAX', url: 'https://max.ru/join/TTXGYjUGWffAhztvTLvZDS5q58d5h_voaVrC8Wssukw', note: 'Приглашение в группу СПК «ХОРОШОВО-1» в MAX' },
    { id: 'whatsapp', label: 'WhatsApp', url: 'https://chat.whatsapp.com/1zFsyb2wnzHBUMQd05ImyW?s=cl&p=a&iam=2', note: 'Приглашение в чат СПК «ХОРОШОВО-1» в WhatsApp' },
    { id: 'vk', label: 'VK', url: 'https://vk.com/club228905465', note: 'Сообщество СПК «ХОРОШОВО-1» во ВКонтакте' },
    { id: 'telegram', label: 'Telegram', url: 'https://t.me/SPK_Khoroshovo_1', note: 'Канал СПК «ХОРОШОВО-1» в Telegram' },
  ] satisfies MessengerLink[],
  infrastructure: [
    { id: 'power', title: 'Электросети и освещение', status: 'warning', stateLabel: 'В ФЭО отмечен переход на прямые договоры', detail: 'По тексту ФЭО 2025–2026 гг. прежний договор с АО «Мосэнергосбыт» расторгнут; заложен резерв 396 000 ₽ на период 2024–2026 гг.' },
    { id: 'waste', title: 'Площадка ТКО', status: 'ok', stateLabel: 'Договор с ООО «Каширский РО» № КРО2019-9003083', detail: 'Лето (01.05–31.10): 3 контейнера 1,1 м³ 3 раза/нед. Зима (01.11–30.04): 2 контейнера по понедельникам. Сетка сухих отходов: 2 раза/мес.' },
    { id: 'roads', title: 'Въезды и внутренние проезды', status: 'warning', stateLabel: 'Есть замечания садоводов по зимней расчистке 2025–2026 гг.', detail: 'Отмечены замечания по 5-й, 6-й и 7-й линиям в направлении пожарных ворот, проезду к центральным воротам, площадке ТБО и остановке. Замечания отражают обращения садоводов, а не подтверждённую оценку качества всех работ.' },
    { id: 'mowing', title: 'Покос травы и благоустройство', status: 'warning', stateLabel: 'Есть замечания по летнему сезону 2026 г.', detail: 'В замечаниях садоводов указаны обочины и подходы к колодцам. Сведения приведены без персональных данных и адресной привязки к частным участкам.' },
  ] satisfies InfrastructureItem[],
  budgetPeriod: '2025–2026 гг. (план по проектам ФЭО; фактическое исполнение по статьям ожидает сверки)',
  budget: [
    { id: 'chairman', label: 'Расходы на председателя (з/п, налоги, бензин, связь)', planRub: 666_683.52, spentRub: null, note: '55 556,96 ₽/мес. (оклад на руки 35 000 ₽, налоги и взносы 196 727,52 ₽/год, поездки 38 556 ₽/год, связь 11 400 ₽/год)' },
    { id: 'guards', label: 'Услуги сторожей (2 ставки, график 15/15, связь)', planRub: 641_400, spentRub: null, note: '53 450 ₽/мес.: 2 × 26 600 ₽/мес. по ГПХ + связь 3 000 ₽/год' },
    { id: 'electricity-reserve', label: 'Электроэнергия (резерв за 2024–2026 гг.)', planRub: 396_000, spentRub: null, note: '16 500 ₽/мес. × 24 мес. (в таблице ФЭО также приведено 33 000 ₽/мес.)' },
    { id: 'waste-removal', label: 'Вывоз ТБО (ООО «Каширский региональный оператор»)', planRub: 390_388.18, spentRub: null, note: 'Лето: 310 452,82 ₽ (6 мес.); зима: 79 935,36 ₽ (6 мес.)' },
    { id: 'accounting', label: 'Ведение бухучёта («1С:БухОбслуживание СОДЕЙСТВИЕ»)', planRub: 312_000, spentRub: null, note: '26 000 ₽/мес.' },
    { id: 'snow-clearing', label: 'Расчистка дорог и проездов от снега зимой', planRub: 216_000, spentRub: null, note: '13 500 ₽/смена × 4 раза/мес. × 4 мес.' },
    { id: 'grass-mowing', label: 'Механизированный покос травы на ЗОП', planRub: 210_000, spentRub: null, note: '70 000 ₽ × 3 раза за сезон (июнь–сентябрь)' },
    { id: 'legal', label: 'Юридическое сопровождение и взыскание долгов', planRub: 204_000, spentRub: null, note: '17 000 ₽/мес.' },
    { id: 'contingency', label: 'Непредвиденные расходы и ремонт ворот/периметра', planRub: 120_000, spentRub: null, note: '10 000 ₽/мес.' },
    { id: 'bank', label: 'Обслуживание расчётного счёта (АО «Россельхозбанк»)', planRub: 37_259.06, spentRub: null, note: '3 104,92 ₽/мес.' },
    { id: 'postage', label: 'Почтовые расходы (заказные письма с описью)', planRub: 24_000, spentRub: null, note: '2 000 ₽/мес.' },
    { id: 'waste-site-care', label: 'Обслуживание контейнерной площадки ТБО', planRub: 21_000, spentRub: null, note: '1 750 ₽/мес. по договору ГПХ' },
    { id: 'website', label: 'Сайт СПК «Хорошово-1» и домен', planRub: 17_109, spentRub: null, note: '1 425,75 ₽/мес. (домен 119 ₽ + тариф 16 990 ₽ в проекте ФЭО)' },
    { id: 'stationery', label: 'Канцелярские товары, членские книжки, картриджи', planRub: 12_000, spentRub: null, note: '1 000 ₽/мес.' },
    { id: 'guardhouse-care', label: 'Обслуживание сторожки № 1 (доля 50% с СПК «Хорошово-2»)', planRub: 10_000, spentRub: null, note: '833,33 ₽/мес. (20 000 ₽/год на 2 кооператива)' },
  ] satisfies BudgetLine[],
  budgetTotals: { membershipPlanYearRub: 3_277_839.76, membershipPlanMonthRub: 273_153.31, targetPlanYearRub: 1_370_370.20, targetPerPlotCalculatedRub: 5_019.67 },
  targetBudget: [
    { id: 'reserve-fund', label: 'Резервный фонд СПК (150 ₽/мес. × 12 мес. × 273 уч.)', planRub: 491_400, spentRub: null, note: '1 800,00 ₽ с участка' },
    { id: 'road-gravel', label: 'Отсыпка 2 участков въездной дороги (щебень 20×40 + трактор)', planRub: 417_400, spentRub: null, note: '1 528,94 ₽ с участка (центральный и пожарный въезды)' },
    { id: 'drainage-channels', label: 'Расчистка мелиоративных каналов с дроблением в щепу', planRub: 240_000, spentRub: null, note: '879,12 ₽ с участка' },
    { id: 'guardhouse-repair', label: 'Ремонт сторожки № 1 (50% доли с СПК «Хорошово-2»)', planRub: 69_926.60, spentRub: null, note: '256,14 ₽ с участка (пол, линолеум, канализация, сантехника)' },
    { id: 'brush-clearing', label: 'Вырубка поросли на ЗОП и у ТП с дроблением в щепу', planRub: 60_000, spentRub: null, note: '219,78 ₽ с участка' },
    { id: 'cameras', label: 'Камеры наблюдения на площадку ТБО и сторожку № 2 (2 шт.)', planRub: 43_600, spentRub: null, note: '159,71 ₽ с участка (включая монтаж и связь)' },
    { id: 'info-board', label: 'Информационный щит с дверцей на замке', planRub: 22_000, spentRub: null, note: '80,59 ₽ с участка' },
    { id: 'motor-pump', label: 'Мотопомпа бензиновая BRAIT BR-WP-30D(7) для грязной воды', planRub: 21_920.60, spentRub: null, note: '80,30 ₽ с участка (60 000 л/ч, напор 25 м)' },
    { id: 'fire-hose', label: 'Рукав напорный с головками (20 м)', planRub: 4_123, spentRub: null, note: '15,10 ₽ с участка' },
  ] satisfies BudgetLine[],
  accountingSummaryGirBo: [
    { year: 2021, receivedRub: 5_200_000, spentRub: 5_763_000, cashEndRub: 410_000 },
    { year: 2022, receivedRub: 2_316_000, spentRub: 789_000, cashEndRub: 1_928_000 },
    { year: 2023, receivedRub: 1_634_000, spentRub: 1_861_000, cashEndRub: 1_700_000 },
    { year: 2024, receivedRub: 1_984_000, spentRub: 84_000, cashEndRub: 1_900_000 },
    { year: 2025, receivedRub: 1_217_000, spentRub: 948_000, cashEndRub: 2_168_000 },
  ] satisfies AccountingYear[],
  accountingNote: 'Сводные показатели приведены по справке ГИР БО и не являются постатейной расшифровкой сметы. Требуется сверка межформенных и межпериодных расхождений: в том числе 1 700 тыс. ₽ на стыке 2023/2024 гг. и 1 тыс. ₽ за 2025 г.',
  meetings: [
    {
      id: 'board-meeting-2026-01-31',
      date: '31.01.2026 (проект протокола от 09.02.2026)',
      title: 'Заседание Правления СПК «ХОРОШОВО-1»',
      quorum: '7 из 12 членов Правления',
      points: [
        'Рассмотрение Положения о персональных данных',
        'Очный и дистанционный форматы заседаний Правления',
        'Приёмка работ комиссией в составе двух членов СПК и председателя',
        'Предварительное согласование договоров Правлением',
        'Выдача копий документов органам управления и контроля — до 5 рабочих дней',
        'В предоставленной копии проекта протокола подпись председателя отсутствует; проект не следует выдавать за окончательно подписанный протокол',
      ],
    },
    {
      id: 'charter-rules',
      date: 'Регламент по Уставу (пп. 10.4, 10.8)',
      title: 'Порядок созыва общих собраний СПК «ХОРОШОВО-1»',
      quorum: 'Более 50% членов с внесённым паевым взносом',
      points: [
        'Очередное собрание созывается не реже 1 раза в год; уведомление — не позднее 10 дней и не ранее 30 дней до даты',
        'Внеочередное собрание созывается не менее чем за 3 дня (в т.ч. по требованию от 1/3 членов)',
        'Годовой отчёт, баланс и смета перед утверждением проверяются Ревизионной комиссией (пп. 13.2–13.3 Устава)',
      ],
    },
  ] satisfies MeetingItem[],
  accessPoints: [
    { id: 'central-entry', name: 'Центральный въезд (пост охраны)', detail: 'Точка доступа на территорию кооператива.' },
    { id: 'fire-entry', name: 'Пожарный въезд (ворота)', detail: 'Пожарный въезд на территорию кооператива.' },
    { id: 'gate-1', name: 'Калитка № 1', detail: 'Пешеходная точка доступа.' },
    { id: 'gate-2', name: 'Калитка № 2', detail: 'Пешеходная точка доступа.' },
    { id: 'gate-3', name: 'Калитка № 3', detail: 'Пешеходная точка доступа.' },
    { id: 'gate-4', name: 'Калитка № 4', detail: 'Пешеходная точка доступа.' },
  ] satisfies TerritoryPoint[],
  territoryPoints: [
    { id: 'central-gate', name: 'Центральные ворота и сторожка № 1', detail: 'Совместная эксплуатация с СПК «Хорошово-2»; участок отсыпки № 1 до площадки ТКО' },
    { id: 'fire-gate', name: 'Пожарный въезд и сторожка № 2', detail: 'Участок отсыпки № 2 до внутреннего перекрёстка; запланирована камера' },
    { id: 'waste-site', name: 'Контейнерная площадка ТБО', detail: 'Контейнеры 1,1 м³ и сетка раздельного сбора; запланирована камера наблюдения' },
    { id: 'drainage', name: 'Мелиоративные каналы и охранные зоны ТП', detail: 'Расчистка поросли и механизированный покос ЗОП (140 022 м²)' },
  ] satisfies TerritoryPoint[],
  localHelpers: [
    { id: 'snow', role: 'Расчистка проездов от снега', contact: 'Телефон через правление', note: 'Плановая смена по ФЭО: подача техники + 4 часа работы (13 500 ₽/смена)' },
    { id: 'guard', role: 'Круглосуточная охрана (сторожка)', contact: 'Корпоративный номер ожидает публикации', note: '2 ставки, сменный график 15/15' },
  ] satisfies LocalHelper[],
};
