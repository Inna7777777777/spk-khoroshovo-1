export function mondayFirstIndex(day: number): number {
  return (day + 6) % 7;
}
export function parseCalendarDate(value: string): Date | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (iso) {
    const year = Number(iso[1]), month = Number(iso[2]) - 1, day = Number(iso[3]);
    const date = new Date(year, month, day);
    return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
  }
  const local = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:,?\s.*)?$/);
  if (local) {
    const day = Number(local[1]), month = Number(local[2]) - 1, year = Number(local[3]);
    const date = new Date(year, month, day);
    return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
  }
  const russian = value.toLocaleLowerCase('ru-RU').match(/^(\d{1,2})\s+([а-яё]+)\s+(\d{4})$/);
  const russianMonths:Record<string,number> = {января:0,февраля:1,марта:2,апреля:3,мая:4,июня:5,июля:6,августа:7,сентября:8,октября:9,ноября:10,декабря:11};
  if (russian && russianMonths[russian[2]!] !== undefined) {
    const day=Number(russian[1]),month=russianMonths[russian[2]!]!,year=Number(russian[3]);
    const date=new Date(year,month,day);
    return date.getFullYear()===year&&date.getMonth()===month&&date.getDate()===day?date:null;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}
