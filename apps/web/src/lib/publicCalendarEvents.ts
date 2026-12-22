export type PublicCalendarMeeting = { id:string; title:string; date?:string; startsAt?:string; detail?:string; form?:string };
export type PublicCalendarItem = { id:string; title:string; date:string; category:string; description:string; target:'calendar'|'meetings'|'billing'|'contacts' };

const monthIndex:Record<string,number>={января:0,февраля:1,марта:2,апреля:3,мая:4,июня:5,июля:6,августа:7,сентября:8,октября:9,ноября:10,декабря:11};
function meetingDate(item:PublicCalendarMeeting):string {
 if(item.date)return item.date;
 if(item.startsAt){const time=Date.parse(item.startsAt);if(Number.isFinite(time))return new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(time));}
 return 'Дата не указана';
}
export function buildPublicCalendarItems(meetings:PublicCalendarMeeting[],now=new Date()):PublicCalendarItem[]{
 const seasonal:PublicCalendarItem[]=[
  {id:'public-snow-retention',title:'Снегозадержание',date:'15 января 2027',category:'Сезонные работы',description:'Проверить снегозадерживающие щиты, крепления и распределение снега; убедиться, что снег не перекрывает водоотводы, проезды и доступ к общему имуществу.',target:'calendar'},
  {id:'public-winter-pruning',title:'Зимняя обрезка',date:'15 февраля 2027',category:'Сезонные работы',description:'Санитарная обрезка сухих и повреждённых ветвей с соблюдением требований безопасности и сезонных ограничений.',target:'calendar'},
  {id:'public-tko',title:'Вывоз ТКО — зимний график',date:'По сезонному графику',category:'ТКО',description:'Зимний график вывоза: по понедельникам. Актуальное время и возможные изменения уточняются у регионального оператора.',target:'contacts'},
 ];
 const due=new Date(now.getFullYear(),now.getMonth()+(now.getDate()>10?1:0),10);
 const dues:PublicCalendarItem={id:'public-dues',title:'Срок оплаты взносов',date:due.toLocaleDateString('ru-RU'),category:'Платежи',description:'Срок оплаты членского взноса — не позднее 10-го числа следующего месяца в соответствии с п. 6.3 Устава.',target:'billing'};
 const meetingsList=meetings.map(item=>({id:'meeting-'+item.id,title:item.title,date:meetingDate(item),category:'Собрание',description:item.detail??item.form??'Информация о повестке и документах доступна в личном кабинете.',target:'meetings' as const}));
 return [...meetingsList,...seasonal,dues];
}
