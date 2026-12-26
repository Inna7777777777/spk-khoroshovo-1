export type PublicCalendarMeeting = { id:string; title:string; date?:string; startsAt?:string; detail?:string; form?:string };
export type PublicCalendarItem = { id:string; title:string; date:string; category:string; description:string; target:'calendar'|'meetings'|'billing'|'contacts' };

function meetingDate(item:PublicCalendarMeeting):string {
 if(item.date)return item.date;
 if(item.startsAt){const time=Date.parse(item.startsAt);if(Number.isFinite(time))return new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(time));}
 return 'Дата не указана';
}
export function buildPublicCalendarItems(meetings:PublicCalendarMeeting[]):PublicCalendarItem[]{
 return meetings.map(item=>({
  id:'meeting-'+item.id,
  title:item.title,
  date:meetingDate(item),
  category:'Собрание',
  description:item.detail??item.form??'Информация о повестке и документах доступна в личном кабинете.',
  target:'meetings',
 }));
}
