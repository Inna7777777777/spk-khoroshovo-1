// Публичные типы данных. Сами значения хранятся в apps/web/public/data/*.json.
export type NetworkStatus = 'ok' | 'seasonal' | 'warning' | 'pending';
export type PublicChannelId = 'max' | 'whatsapp' | 'vk' | 'telegram';
export type MessengerConfigurationStatus = 'configured' | 'not_configured';

export interface InfrastructureItem { id: string; title: string; status: NetworkStatus; stateLabel: string; detail: string; }
export interface BudgetLine { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string; documents?: PublicDocument[]; }
export interface MeetingItem { id: string; date: string; title: string; quorum: string; points: string[]; documents?: PublicDocument[]; }
export interface RevisionNote { id: string; title: string; body: string; documents?: PublicDocument[]; }
export interface TerritoryPoint { id: string; name: string; detail: string; }
export interface LocalHelper { id: string; role: string; contact: string; note: string; }
export interface MessengerLink { id: PublicChannelId; label: string; url: string | null; note: string; }
export interface AccountingYear { year: number; receivedRub: number; spentRub: number; cashEndRub: number; }

export interface PublicDocument { id: string; title: string; fileName: string; path: string; sizeLabel?: string; sha256?: string; }
