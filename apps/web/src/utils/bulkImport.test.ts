import { detectPersonalData, parseBudgetRows, parseCsv } from './bulkImport.ts';
function assert(condition:boolean,message:string):void { if(!condition) throw new Error('bulkImport test failed: '+message); }
export function runBulkImportUnitTests():void {
 const csv=parseCsv('Статья;План;Факт;Примечание\nДорога;1000;;Нет подтверждения\nКанава;500;250;Акт');
 assert(csv.length===2,'CSV rows parsed');
 const chair=parseBudgetRows(csv,'CHAIRMAN');
 assert(chair.lines[0].spentRub===null,'empty fact remains null');
 assert(chair.lines[1].spentRub===null,'chairman cannot import actuals');
 assert(chair.warnings.length===1,'actuals skipped with warning');
 const accountant=parseBudgetRows(csv,'ACCOUNTANT');
 assert(accountant.lines[0].spentRub===null,'accountant empty fact remains null');
 assert(accountant.lines[1].spentRub===250,'accountant fact imported');
 const warnings=detectPersonalData('Телефон +7 916 123-45-67, email test@example.ru, паспорт 4510 123456');
 assert(warnings.some(w=>w.code==='RU_PHONE'),'Russian phone detected');
 assert(warnings.some(w=>w.code==='EMAIL'),'email detected');
 assert(warnings.some(w=>w.code==='PASSPORT'),'passport-like sequence detected');
}
runBulkImportUnitTests();
console.log('WEB_UNIT_TEST_OK bulk import parsing, permissions and personal-data checks');
