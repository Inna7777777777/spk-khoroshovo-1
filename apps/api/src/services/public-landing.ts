import {hasPermission,type RoleCode} from '@spk/permissions';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const LANDING_SECTIONS=['infrastructure','accessPoints','announcements','messengerLinks','membershipBudget','targetBudget','agendaProjects','budgetApproval','accountingSummary','financialNotes','revisionNotes','meetings','documents','contacts','gateCameras','radioSettings'] as const;
export type LandingSection=(typeof LANDING_SECTIONS)[number];
const BUDGET_PERIOD_IDS=['2025-2026','2026-2027'] as const;
const PUBLIC_DATA_ROOT=fileURLToPath(new URL('../../../../apps/web/public/data/',import.meta.url));
function readPublicJson<T>(file:string):T|null{
 try{return JSON.parse(readFileSync(resolve(PUBLIC_DATA_ROOT,file),'utf8')) as T;}catch{return null;}
}
export function mergePublicLandingSections(
 defaults: Record<string, unknown>,
 stored: Array<{ section: string; content: unknown }>,
): Record<string, unknown> {
 const overrides = Object.fromEntries(stored
  .filter(row => LANDING_SECTIONS.includes(row.section as LandingSection))
  .map(row => [row.section, row.content]));
 // The official payment instructions are a pinned public notice. An empty or
 // partially edited database section must not silently hide verified bank details.
 const announcementRow = stored.find(row => row.section === 'announcements');
 if (announcementRow) {
  const defaultItems = Array.isArray(defaults.announcements) ? defaults.announcements.filter(obj) : [];
  const storedValue = announcementRow.content;
  const storedItems = Array.isArray(storedValue)
   ? storedValue.filter(obj)
   : obj(storedValue) && Array.isArray(storedValue.items) ? storedValue.items.filter(obj) : [];
  const defaultPayment = defaultItems.filter(item => item.id === 'payment-details');
  const hasCompletePayment = storedItems.some(item =>
   item.id === 'payment-details' && Array.isArray(item.paymentDetails) && item.paymentDetails.length >= 4);
  const items = [
   ...storedItems.filter(item => item.id !== 'payment-details'),
   ...(hasCompletePayment ? storedItems.filter(item => item.id === 'payment-details') : defaultPayment),
  ];
  overrides.announcements = Array.isArray(storedValue)
   ? items
   : obj(storedValue) ? { ...storedValue, items } : items;
 }
 const documentRow = stored.find(row => row.section === 'documents');
 if (documentRow) {
  const defaultValue = defaults.documents;
  const defaultItems = Array.isArray(defaultValue)
   ? defaultValue.filter(obj)
   : obj(defaultValue) && Array.isArray(defaultValue.items) ? defaultValue.items.filter(obj) : [];
  const storedValue = documentRow.content;
  const storedItems = Array.isArray(storedValue)
   ? storedValue.filter(obj)
   : obj(storedValue) && Array.isArray(storedValue.items) ? storedValue.items.filter(obj) : [];
  // The public personal-data policy is a required public notice. Keep it visible
  // even when an explicitly saved document section contains no other documents.
  const defaultPolicy = defaultItems.filter(item => item.id === 'personal-data-policy' && item.isPublic === true);
  const storedPolicy = storedItems.filter(item =>
   item.id === 'personal-data-policy' && item.isPublic === true && typeof item.path === 'string' && !!item.path.trim());
  const items = [
   ...storedItems.filter(item => item.id !== 'personal-data-policy'),
   ...(storedPolicy.length ? storedPolicy : defaultPolicy),
  ];
  overrides.documents = Array.isArray(storedValue)
   ? items
   : obj(storedValue) ? { ...storedValue, items } : { items };
 }
 return { ...defaults, ...overrides };
}

export function loadPublicLandingDefaults(){
 const base=readPublicJson<Record<string,any>>('landing.json')??{};
 const list=(file:string)=>readPublicJson<Record<string,unknown>[]>(file)??[];
 const documents=Array.isArray(base.documents)?base.documents.map((document:Record<string,unknown>)=>({
  ...document,
  path:document.id==='ustav-current'?'/docs/ustav-spk-khoroshovo-1.pdf':document.path,
  category:document.id==='ustav-current'?'charter':document.category,
 })): [{id:'ustav-current',title:'Устав СПК «Хорошово-1» — зарегистрированная редакция (PDF)',fileName:'ustav-spk-khoroshovo-1.pdf',path:'/docs/ustav-spk-khoroshovo-1.pdf',category:'charter',isPublic:true}];
 return {
  organization:base.organization??'СПК «ХОРОШОВО-1»',
  legal:base.legal??{fullName:'Садоводческий потребительский кооператив «ХОРОШОВО-1»'},
  location:base.location??'Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово',
  territoryStats:base.territoryStats??{arrayAreaHa:94.5,siteAreaHa:47.96,commonLandSqm:140022,individualLandSqm:339600,plotAreaSqm:'1 200 ± 24 м²',plannedPlots:283,ownedPlots:267,unownedPlots:16},
  accountingSummaryGirBo:Array.isArray(base.accountingSummaryGirBo)?base.accountingSummaryGirBo:[],
  accountingNote:typeof base.accountingNote==='string'?base.accountingNote:'',
  contributionsPolicy:base.contributionsPolicy??null,
  localHelpers:{items:Array.isArray(base.localHelpers)?base.localHelpers:[]},
  infrastructure:{items:list('infrastructure.json')},
  accessPoints:{items:list('access-points.json')},
  announcements:{items:list('announcements.json')},
  messengerLinks:{items:list('messengers.json')},
  documents:{items:documents},
  contacts:{items:[{id:'chair',role:'Председатель правления',fullName:'Ляхова Анастасия Михайловна',email:'spk_horoshovo-1@mail.ru',ogrn:'1167746829579',inn:'7720352009',kpp:'772401001'}]},
  charterSummary:readPublicJson<Record<string,unknown>>('charter-summary.json'),
 };
}

const PERM:Record<LandingSection,string>={infrastructure:'landing:edit_infrastructure',accessPoints:'landing:edit_access_points',announcements:'landing:edit_announcements',messengerLinks:'landing:edit_messengers',membershipBudget:'landing:edit_projects',targetBudget:'landing:edit_projects',agendaProjects:'landing:edit_projects',budgetApproval:'landing:edit_budget',accountingSummary:'landing:edit_finance',financialNotes:'landing:edit_finance',revisionNotes:'landing:edit_revision',meetings:'meetings:manage',documents:'docs:write',contacts:'landing:edit_messengers',gateCameras:'landing:edit_messengers',radioSettings:'landing:edit_messengers'};
export function canEditLandingSection(roles:RoleCode|readonly RoleCode[],section:string):boolean{
 if(!LANDING_SECTIONS.includes(section as LandingSection))return false;
 const assignedRoles:readonly RoleCode[]=typeof roles==='string'?[roles]:roles;
 if((section==='membershipBudget'||section==='targetBudget')&&hasPermission(assignedRoles,'budget:write_actuals'))return true;
 return hasPermission(assignedRoles,PERM[section as LandingSection] as never);
}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function sanitizeLandingValue(value: unknown): unknown {
 if (typeof value === 'string') return value
  .replace(/<(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  .replace(/<[^>]*>/g, '')
  .replace(/javascript\s*:/gi, '')
  .replace(/data\s*:\s*text\/html/gi, '');
 if (Array.isArray(value)) return value.map(sanitizeLandingValue);
 if (obj(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeLandingValue(item)]));
 return value;
}
const publicPhonePattern=/(?:\+?7|8)[\s().-]*\d{3}[\s().-]*\d{3}[\s().-]*\d{2}[\s().-]*\d{2}/i;
const stripPublicPhonePattern=/(?:\+?7|8)[\s().-]*\d{3}[\s().-]*\d{3}[\s().-]*\d{2}[\s().-]*\d{2}/gi;
const publicNamePattern=/(?<![А-ЯЁа-яё])(?:(?:[А-ЯЁ]\.\s*){1,3}[А-ЯЁ][а-яё]{2,}|[А-ЯЁ][а-яё]{2,}(?:\s*[А-ЯЁ]\.){1,3}|[А-ЯЁ][а-яё]{2,}(?:\s+[А-ЯЁ][а-яё]{2,}){1,2})(?![А-ЯЁа-яё])/u;
const stripPublicNamePattern=/(?<![А-ЯЁа-яё])(?:(?:[А-ЯЁ]\.\s*){1,3}[А-ЯЁ][а-яё]{2,}|[А-ЯЁ][а-яё]{2,}(?:\s*[А-ЯЁ]\.){1,3}|[А-ЯЁ][а-яё]{2,}(?:\s+[А-ЯЁ][а-яё]{2,}){1,2})(?![А-ЯЁа-яё])/gu;
export const sanitizePublicText=(value:string)=>value.replace(stripPublicPhonePattern,'').replace(stripPublicNamePattern,'').trim();
const rub=(v:unknown)=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0);const safeHttps=(v:unknown)=>{if(v===undefined||v===null)return true;if(typeof v!=='string')return false;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
const sectionItems=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.filter(obj):obj(value)&&Array.isArray(value.items)?value.items.filter(obj):[];
const safePublicUrl=(value:unknown):string|null=>{
 if(typeof value!=='string'||!safeHttps(value))return null;
 try{
  const url=new URL(value);
  if(url.hash||[...url.searchParams.keys()].some(key=>/(?:token|secret|password|pwd|credential|signature|sig|code|api[_-]?key|access[_-]?token|auth)/i.test(key)))return null;
  if(/(?:^|\/)bot[^/]*(?:$|\?)/i.test(url.pathname))return null;
  return url.toString();
 }catch{return null;}
};
function lines(v:unknown):boolean{return Array.isArray(v)&&v.length<=500&&v.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.label==='string'&&!!x.label.trim()&&rub(x.planRub)&&rub(x.spentRub)&&(x.note===undefined||typeof x.note==='string'));}
export function validateLandingSectionPayload(section:string,payload:unknown):Record<string,unknown>{
 let normalized:Record<string,unknown>;
 if(!LANDING_SECTIONS.includes(section as LandingSection))throw Error('INVALID_LANDING_SECTION');if(!obj(payload))throw Error('INVALID_LANDING_CONTENT');if(JSON.stringify(payload).length>200000)throw Error('LANDING_CONTENT_TOO_LARGE');normalized=sanitizeLandingValue(payload) as Record<string,unknown>;
 // Normalize optional form values before validating. HTML inputs commonly send
 // an empty string for an intentionally cleared URL/date field.
 if(section==='messengerLinks'||section==='gateCameras'){
  const items=Array.isArray(normalized.items)?normalized.items.map(item=>obj(item)?{...item,...('url' in item?{url:typeof item.url==='string'&&!item.url.trim()?(section==='gateCameras'?'':null):item.url}:{}),...('botUrl' in item?{botUrl:typeof item.botUrl==='string'&&!item.botUrl.trim()?null:item.botUrl}:{})}:item):normalized.items;
  normalized={...normalized,items};
 }
 if(section==='budgetApproval'&&normalized.protocolDate==='')normalized={...normalized,protocolDate:null};
 if(section==='membershipBudget'||section==='targetBudget'){
  if(normalized.lines!==undefined&&!lines(normalized.lines))throw Error('INVALID_BUDGET_LINES');
  if(normalized.periods!==undefined){
   if(!obj(normalized.periods)||Object.keys(normalized.periods).some(key=>!['2024-2025','2025-2026','2026-2027'].includes(key)))throw Error('INVALID_BUDGET_PERIODS');
   for(const [periodId,period] of Object.entries(normalized.periods)){
    if(!obj(period)||period.periodId!==periodId||!lines(period.lines)||!Number.isInteger(period.ownerPlots)||Number(period.ownerPlots)<=0||!Number.isInteger(period.months)||Number(period.months)<=0||![period.yearTotalRub,period.periodTotalRub,period.monthTotalRub,period.perPlotYearRub,period.perPlotPeriodRub].every(value=>typeof value==='number'&&Number.isFinite(value)&&value>=0))throw Error('INVALID_BUDGET_PERIOD');
   }
  }
  if(normalized.lines===undefined&&normalized.periods===undefined)throw Error('INVALID_BUDGET_LINES');
 }
 else if(section==='infrastructure'){if(!Array.isArray(normalized.items)||normalized.items.length>100||!normalized.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.title==='string'&&['ok','seasonal','warning','pending'].includes(String(x.status))&&typeof x.stateLabel==='string'&&typeof x.detail==='string'))throw Error('INVALID_INFRASTRUCTURE');}
 else if(section==='accessPoints'){if(!Array.isArray(normalized.items)||normalized.items.length!==6||!normalized.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.detail==='string'&&((x.lat===undefined||x.lat===null)&&(x.lon===undefined||x.lon===null)||typeof x.lat==='number'&&Number.isFinite(x.lat)&&x.lat>=-90&&x.lat<=90&&typeof x.lon==='number'&&Number.isFinite(x.lon)&&x.lon>=-180&&x.lon<=180)))throw Error('INVALID_ACCESS_POINTS');}
 else if(section==='messengerLinks'){if(!Array.isArray(normalized.items)||normalized.items.length>4||!normalized.items.every(x=>obj(x)&&['max','whatsapp','vk','telegram'].includes(String(x.id))&&typeof x.label==='string'&&(x.url===null||(typeof x.url==='string'&&safeHttps(x.url)))&&safeHttps(x.botUrl)&&typeof x.note==='string'))throw Error('INVALID_MESSENGER_LINKS');}
 else if(['announcements','agendaProjects','revisionNotes','meetings'].includes(section)){if(!Array.isArray(normalized.items)||normalized.items.length>200||!normalized.items.every(x=>obj(x)&&typeof x.title==='string'&&!!x.title.trim()&&typeof x.body==='string'&&x.body.length<=10000))throw Error('INVALID_PUBLIC_ITEMS');}
 else if(section==='documents'){if(!Array.isArray(normalized.items)||normalized.items.length>200||!normalized.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.title==='string'&&typeof x.fileName==='string'&&typeof x.category==='string'&&typeof x.isPublic==='boolean'&&typeof x.showTextPreview==='boolean'&&typeof x.extractedText==='string'&&x.extractedText.length<=200000&&typeof x.uploadedAt==='string'))throw Error('INVALID_PUBLIC_DOCUMENTS');}
 else if(section==='contacts'){if(!Array.isArray(normalized.items)||normalized.items.length>3||!normalized.items.every(x=>obj(x)&&['chair','board','board-member'].includes(String(x.id))&&typeof x.role==='string'&&(x.phone===undefined||typeof x.phone==='string')&&(x.email===undefined||typeof x.email==='string')))throw Error('INVALID_PUBLIC_CONTACTS');}
 else if(section==='gateCameras'){if(!Array.isArray(normalized.items)||normalized.items.length!==2||!normalized.items.every(x=>obj(x)&&['central','fire'].includes(String(x.id))&&typeof x.label==='string'&&['hls','webrtc','snapshot'].includes(String(x.mode))&&typeof x.url==='string'&&(!x.url||/^https:\/\//.test(x.url))&&!String(x.url).includes('@')))throw Error('INVALID_GATE_CAMERA_SETTINGS');}
 else if(section==='radioSettings'){if(typeof normalized.playlistUrl!=='string'||normalized.playlistUrl.length>2000)throw Error('INVALID_RADIO_SETTINGS');try{const url=new URL(normalized.playlistUrl);if(url.protocol!=='https:'||url.username||url.password||!['music.yandex.ru','music.yandex.by','music.yandex.kz','vk.com','vk.ru','m.vk.com'].includes(url.hostname.toLowerCase()))throw Error('INVALID_RADIO_PLAYLIST_URL');}catch{throw Error('INVALID_RADIO_PLAYLIST_URL');}}
 else if(section==='budgetApproval'){
  if(typeof normalized.approved!=='boolean')throw Error('INVALID_BUDGET_APPROVAL');
  if(normalized.approved){
   if(typeof normalized.protocolDate!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(normalized.protocolDate)||typeof normalized.protocolNumber!=='string'||!normalized.protocolNumber.trim())throw Error('ASSEMBLY_PROTOCOL_REQUIRED');
   if(!Array.isArray(normalized.periodIds)||normalized.periodIds.length<1||normalized.periodIds.length>BUDGET_PERIOD_IDS.length||new Set(normalized.periodIds).size!==normalized.periodIds.length||!normalized.periodIds.every(id=>typeof id==='string'&&BUDGET_PERIOD_IDS.includes(id as (typeof BUDGET_PERIOD_IDS)[number])))throw Error('BUDGET_APPROVED_PERIODS_REQUIRED');
  }else normalized={...normalized,periodIds:[]};
 }
 else if(section==='accountingSummary'){if(!Array.isArray(normalized.rows)||normalized.rows.length>50||!normalized.rows.every(x=>obj(x)&&Number.isInteger(x.year)&&rub(x.receivedRub)&&rub(x.spentRub)&&rub(x.cashEndRub)))throw Error('INVALID_ACCOUNTING_SUMMARY');}
 else if(section==='financialNotes'){if(typeof normalized.note!=='string'||normalized.note.length>10000)throw Error('INVALID_FINANCIAL_NOTE');}return normalized;
}

export function assertLandingRoleConstraints(roles:RoleCode|readonly RoleCode[],section:string,next:Record<string,unknown>,previous:unknown):void{
 const assignedRoles:readonly RoleCode[]=typeof roles==='string'?[roles]:roles;
 if(hasPermission(assignedRoles,'budget:write_actuals')||(section!=='membershipBudget'&&section!=='targetBudget')||!assignedRoles.some(role=>role==='CHAIRMAN'||role==='BOARD'))return;
 const beforeSection=obj(previous)?previous:{};
 const afterSection=next;
 const beforePeriods=obj(beforeSection.periods)?beforeSection.periods:{};
 const afterPeriods=obj(afterSection.periods)?afterSection.periods:{};
 const periodIds=new Set([...Object.keys(beforePeriods),...Object.keys(afterPeriods),'legacy']);
 for(const periodId of periodIds){
  const beforePeriod=periodId==='legacy'?beforeSection:(obj(beforePeriods[periodId])?beforePeriods[periodId]:{});
  const afterPeriod=periodId==='legacy'?afterSection:(obj(afterPeriods[periodId])?afterPeriods[periodId]:{});
  const before=obj(beforePeriod)&&Array.isArray(beforePeriod.lines)?beforePeriod.lines:[];
  const after=obj(afterPeriod)&&Array.isArray(afterPeriod.lines)?afterPeriod.lines:[];
  const prior=new Map(before.filter(obj).map(line=>[String(line.id),line.spentRub]));
  const afterIds=new Set(after.filter(obj).map(line=>String(line.id)));
  for(const line of after){if(!obj(line))continue;const old=prior.get(String(line.id))??null;if((line.spentRub??null)!==old)throw Error('FORBIDDEN:accountant_spent_rub_only');}
  for(const line of before){if(obj(line)&&(line.spentRub??null)!==null&&!afterIds.has(String(line.id)))throw Error('FORBIDDEN:cannot_remove_line_with_accountant_actuals');}
 }
}

type PublicBudgetPeriod=Record<string,unknown>&{lines:unknown[];published:boolean};
type PublicBudgetSection=Record<string,unknown>&{lines:unknown[];periods:Record<string,PublicBudgetPeriod>};
type PublicBudgetSummary={published:boolean;planRub:number|null;spentRub:number|null};
export function filterPublicBudgetSections(content:Record<string,unknown>):{
 membershipBudget:PublicBudgetSection;
 targetBudget:PublicBudgetSection;
 budgetTotals:{membership:Record<string,PublicBudgetSummary>;target:Record<string,PublicBudgetSummary>};
 published:boolean;
}{
 const approval=obj(content.budgetApproval)?content.budgetApproval:{};
 const validApproval=approval.approved===true&&typeof approval.protocolDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(approval.protocolDate)&&typeof approval.protocolNumber==='string'&&!!approval.protocolNumber.trim()&&Array.isArray(approval.periodIds);
 const approvedPeriods=new Set<string>(validApproval?(approval.periodIds as unknown[]).filter((id):id is string=>typeof id==='string'&&BUDGET_PERIOD_IDS.includes(id as (typeof BUDGET_PERIOD_IDS)[number])):[]);
 const filterSection=(key:'membershipBudget'|'targetBudget')=>{
  const raw=obj(content[key])?content[key]:{};
  const rawPeriods=obj(raw.periods)?raw.periods:{};
  const periods=Object.fromEntries(Object.entries(rawPeriods).filter(([periodId])=>BUDGET_PERIOD_IDS.includes(periodId as (typeof BUDGET_PERIOD_IDS)[number])).map(([periodId,value])=>{
   const period:Record<string,unknown>=obj(value)?value:{};
   const sourceLines:unknown[]=approvedPeriods.has(periodId)&&Array.isArray(period.lines)?period.lines:[];
   const safeLines=sourceLines.filter(obj).map((line,index)=>({
    id:`budget-line-${index+1}`,
    label:typeof line.label==='string'?sanitizePublicText(line.label):'',
    planRub:rub(line.planRub)?line.planRub:null,
    spentRub:rub(line.spentRub)?line.spentRub:null,
    ...(typeof line.note==='string'&&line.note.trim()?{note:sanitizePublicText(line.note)}:{})
   })).filter(line=>line.label);
   const published=safeLines.some(line=>typeof line.planRub==='number'&&Number.isFinite(line.planRub));
   const planComplete=safeLines.length>0&&safeLines.every(line=>typeof line.planRub==='number'&&Number.isFinite(line.planRub));
   const planTotal=planComplete?safeLines.reduce((sum,line)=>sum+(line.planRub as number),0):null;
   const months=typeof period.months==='number'&&Number.isFinite(period.months)&&period.months>0?period.months:null;
   const ownerPlots=typeof period.ownerPlots==='number'&&Number.isFinite(period.ownerPlots)&&period.ownerPlots>0?period.ownerPlots:null;
   const yearTotalRub=planTotal===null?null:months===17?planTotal*12/17:planTotal;
   return [periodId,{
    periodId,
    label:typeof period.label==='string'?sanitizePublicText(period.label):periodId,
    ...(ownerPlots===null?{}:{ownerPlots}),
    ...(months===null?{}:{months}),
    lines:safeLines,
    published,
    yearTotalRub,
    periodTotalRub:planTotal,
    monthTotalRub:planTotal===null||months===null?null:planTotal/months,
    perPlotYearRub:yearTotalRub===null||ownerPlots===null?null:yearTotalRub/ownerPlots,
    perPlotPeriodRub:planTotal===null||ownerPlots===null?null:planTotal/ownerPlots
   }];
  })) as Record<string,PublicBudgetPeriod>;
  return {lines:[],periods} as PublicBudgetSection;
 };
 const membershipBudget=filterSection('membershipBudget');
 const targetBudget=filterSection('targetBudget');
 const summarize=(periods:Record<string,PublicBudgetPeriod>):Record<string,PublicBudgetSummary>=>Object.fromEntries(Object.entries(periods).map(([periodId,value])=>{
  const period:Record<string,unknown>=obj(value)?value:{};
  const lines:unknown[]=Array.isArray(period.lines)?period.lines:[];
   const total=(field:'planRub'|'spentRub')=>lines.length>0&&lines.every((line:unknown)=>obj(line)&&typeof line[field]==='number'&&Number.isFinite(line[field]))?lines.reduce((sum:number,line:unknown)=>sum+(obj(line)?Number(line[field]):0),0):null;
  return [periodId,{published:period.published===true,planRub:total('planRub'),spentRub:total('spentRub')}];
 })) as Record<string,PublicBudgetSummary>;
 const membershipTotals=summarize(obj(membershipBudget.periods)?membershipBudget.periods:{});
 const targetTotals=summarize(obj(targetBudget.periods)?targetBudget.periods:{});
 const published=[...Object.values(membershipTotals),...Object.values(targetTotals)].some((period:any)=>period.published===true);
 return {membershipBudget,targetBudget,budgetTotals:{membership:membershipTotals,target:targetTotals},published};
}

export function sanitizePublicLandingContent(content:Record<string,unknown>){
 const publicKeys=['localHelpers','infrastructure','accessPoints','announcements','messengerLinks','membershipBudget','targetBudget','documents','contacts'];
 const sanitized=Object.fromEntries(publicKeys.filter(key=>Object.prototype.hasOwnProperty.call(content,key)).map(key=>[key,content[key]])) as Record<string,unknown>;
 const accountingSummary:Record<string,unknown>=obj(content.accountingSummary)?content.accountingSummary:{};
 const financialNotes:Record<string,unknown>=obj(content.financialNotes)?content.financialNotes:{};
  if(content.infrastructure!==undefined)sanitized.infrastructure={items:sectionItems(content.infrastructure).map((item,index)=>({id:'infrastructure-'+(index+1),title:typeof item.title==='string'?sanitizePublicText(item.title):'',status:['ok','seasonal','warning','pending'].includes(String(item.status))?item.status:'pending',stateLabel:typeof item.stateLabel==='string'?sanitizePublicText(item.stateLabel):'',detail:typeof item.detail==='string'?sanitizePublicText(item.detail):''}))};
  if(content.accessPoints!==undefined)sanitized.accessPoints={items:sectionItems(content.accessPoints).map((item,index)=>{const hasCoords=typeof item.lat==='number'&&Number.isFinite(item.lat)&&item.lat>=-90&&item.lat<=90&&typeof item.lon==='number'&&Number.isFinite(item.lon)&&item.lon>=-180&&item.lon<=180;return{id:'access-point-'+(index+1),name:typeof item.name==='string'?sanitizePublicText(item.name):'Точка '+(index+1),detail:typeof item.detail==='string'?sanitizePublicText(item.detail):'',...(hasCoords?{lat:item.lat,lon:item.lon}:{}),...(typeof item.xPercent==='number'&&Number.isFinite(item.xPercent)&&item.xPercent>=0&&item.xPercent<=100?{xPercent:item.xPercent}:{}),...(typeof item.yPercent==='number'&&Number.isFinite(item.yPercent)&&item.yPercent>=0&&item.yPercent<=100?{yPercent:item.yPercent}:{}),...(typeof item.approximate==='boolean'?{approximate:item.approximate}:{}),...(typeof item.coordinateNote==='string'?{coordinateNote:sanitizePublicText(item.coordinateNote)}:{})};})};
  if(content.announcements!==undefined)sanitized.announcements={items:sectionItems(content.announcements).map((item,index)=>({id:item.id==='payment-details'?'payment-details':'announcement-'+(index+1),title:typeof item.title==='string'?sanitizePublicText(item.title):'',body:typeof item.body==='string'?sanitizePublicText(item.body):'',...(typeof item.publishedAt==='string'?{publishedAt:item.publishedAt}:{}),...(typeof item.pinned==='boolean'?{pinned:item.pinned}:{}),...(typeof item.kind==='string'?{kind:item.kind}:{}),...(typeof item.intro==='string'?{intro:sanitizePublicText(item.intro)}:{}),...(typeof item.paymentNote==='string'?{paymentNote:sanitizePublicText(item.paymentNote)}:{}),...(Array.isArray(item.paymentDetails)?{paymentDetails:item.paymentDetails.filter(obj).map(detail=>({label:typeof detail.label==='string'?sanitizePublicText(detail.label):'',value:typeof detail.value==='string'?sanitizePublicText(detail.value):''}))}:{}),...(Array.isArray(item.paymentPurposes)?{paymentPurposes:item.paymentPurposes.filter((value):value is string=>typeof value==='string').map(sanitizePublicText)}:{}),...(typeof item.paymentFooter==='string'?{paymentFooter:sanitizePublicText(item.paymentFooter)}:{})}))};
  if(content.messengerLinks!==undefined)sanitized.messengerLinks={items:sectionItems(content.messengerLinks).filter(item=>['max','whatsapp','vk','telegram'].includes(String(item.id))&&item.id!=='telegram-bot'&&(item.id!=='telegram'||item.url==='https://t.me/SPK_Khoroshovo_1')&&!(typeof item.url==='string'&&/t\.me\/[^/]*bot(?:\?|$)/i.test(item.url))).map(item=>{const url=item.url===null?null:safePublicUrl(item.url);const botUrl=item.botUrl===null?null:safePublicUrl(item.botUrl);return{id:item.id,label:typeof item.label==='string'?sanitizePublicText(item.label):String(item.id),url,note:typeof item.note==='string'?sanitizePublicText(item.note):'',...(item.botUrl===null?{botUrl:null}:botUrl?{botUrl}:{})};})};
  if(content.documents!==undefined)sanitized.documents={items:sectionItems(content.documents).filter(item=>item.isPublic===true).map(item=>{const rawPath=typeof item.path==='string'?item.path:'';const safePath=safePublicUrl(rawPath)??(rawPath&&!rawPath.startsWith('//')&&!rawPath.includes('..')&&!rawPath.includes('\\')&&!/%2e|%2f|%5c/i.test(rawPath)&&!/[?#]/.test(rawPath)&&!/^[a-z][a-z0-9+.-]*:/i.test(rawPath)?rawPath:'');return{id:typeof item.id==='string'?item.id:'public-document',title:typeof item.title==='string'?sanitizePublicText(item.title):'',fileName:typeof item.fileName==='string'?sanitizePublicText(item.fileName):'',path:safePath,...(typeof item.sizeLabel==='string'?{sizeLabel:sanitizePublicText(item.sizeLabel)}:{}),...(typeof item.sha256==='string'?{sha256:item.sha256}:{}),...(typeof item.category==='string'?{category:item.category}:{}),isPublic:true,showTextPreview:item.showTextPreview===true,extractedText:item.showTextPreview===true&&typeof item.extractedText==='string'?sanitizePublicText(item.extractedText):'',...(typeof item.uploadedAt==='string'?{uploadedAt:item.uploadedAt}:{})};})};
 const rawContacts=obj(content.contacts)?content.contacts:{};
 const rawHelpers=obj(content.localHelpers)?content.localHelpers:{};
 const rawHelperItems=Array.isArray(content.localHelpers)?content.localHelpers:Array.isArray(rawHelpers.items)?rawHelpers.items:[];
 const helperItems=rawHelperItems.filter(obj).map((item,index)=>({
  id:`helper-${index+1}`,
  role:typeof item.role==='string'?(publicNamePattern.test(item.role)?'Сервис кооператива':sanitizePublicText(item.role)):'Сервис кооператива',
  contact:typeof item.contact==='string'&&(publicPhonePattern.test(item.contact)||publicNamePattern.test(item.contact))?'Контакт через правление':typeof item.contact==='string'?sanitizePublicText(item.contact):'Контакт через правление',
  note:typeof item.note==='string'?item.note.replace(stripPublicPhonePattern,'контакт через правление').replace(stripPublicNamePattern,'').trim():'',
  }));
 sanitized.localHelpers={items:helperItems};
 const roleById:Record<string,string>={chair:'Председатель правления',board:'Правление','board-member':'Член правления'};
 const approvedPublicEmail='spk_horoshovo-1@mail.ru';
 const contactItems=Array.isArray(rawContacts.items)?rawContacts.items.filter(obj).flatMap(item=>{
  const id=typeof item.id==='string'?item.id:'';
  const role=roleById[id];
  if(!role)return [];
  const candidate=typeof item.email==='string'?item.email.trim().toLowerCase():'';
  const email=approvedPublicEmail&&candidate===approvedPublicEmail&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)?candidate:'';
  return [{id,role,...(id==='chair'?{fullName:'Ляхова Анастасия Михайловна',ogrn:'1167746829579',inn:'7720352009',kpp:'772401001'}:{}),...(email?{email}:{})}];
 }):[];
 const officialChair={id:'chair',role:'Председатель правления',fullName:'Ляхова Анастасия Михайловна',email:approvedPublicEmail,ogrn:'1167746829579',inn:'7720352009',kpp:'772401001'};
 const officialChairIndex=contactItems.findIndex(item=>item.id==='chair');
 if(officialChairIndex>=0){const chairEmail=contactItems[officialChairIndex]?.email;contactItems[officialChairIndex]={...officialChair,...(chairEmail?{email:chairEmail}:{})};}
 else contactItems.unshift(officialChair);
 sanitized.contacts={items:contactItems};
  const rawAccountingRows=Array.isArray(accountingSummary.rows)?accountingSummary.rows:Array.isArray(content.accountingSummaryGirBo)?content.accountingSummaryGirBo:[];
  sanitized.accountingSummaryGirBo=rawAccountingRows.filter(obj).filter(row=>typeof row.year==='number'&&Number.isInteger(row.year)&&typeof row.receivedRub==='number'&&Number.isFinite(row.receivedRub)&&typeof row.spentRub==='number'&&Number.isFinite(row.spentRub)&&typeof row.cashEndRub==='number'&&Number.isFinite(row.cashEndRub)).map(row=>({year:row.year,receivedRub:row.receivedRub,spentRub:row.spentRub,cashEndRub:row.cashEndRub}));
 const rawAccountingNote=typeof financialNotes.note==='string'?financialNotes.note:typeof content.accountingNote==='string'?content.accountingNote:null;
 if(rawAccountingNote!==null)sanitized.accountingNote=rawAccountingNote.replace(stripPublicPhonePattern,'').replace(stripPublicNamePattern,'').trim();
 const filteredBudgets=filterPublicBudgetSections(content);
 sanitized.membershipBudget=filteredBudgets.membershipBudget;
 sanitized.targetBudget=filteredBudgets.targetBudget;
 return {content:sanitized,...filteredBudgets};
}

export async function savePublicLandingSection(
 prisma: PrismaClient,
 input: { actorId: string; role: RoleCode; roles?: readonly RoleCode[]; section: string; content: Record<string, unknown>; ip?: string },
){
 return prisma.$transaction(async tx=>{
  const previous=await tx.publicLandingSection.findUnique({where:{section:input.section},select:{content:true}});
  assertLandingRoleConstraints(input.roles??input.role,input.section,input.content,previous?.content??null);
  const saved=await tx.publicLandingSection.upsert({
   where:{section:input.section},
   create:{section:input.section,content:input.content as never,updatedById:input.actorId},
   update:{content:input.content as never,updatedById:input.actorId},
  });
  await appendAuditLog(tx,{actorId:input.actorId,action:'PUBLIC_LANDING_SECTION_UPDATED',entity:'PublicLandingSection',entityId:input.section,meta:{section:input.section,before:previous?.content??null,after:input.content},ip:input.ip});
  return {section:saved.section,content:saved.content,updatedAt:saved.updatedAt};
 });
}


/** Return only safe camera stream settings to an authenticated portal session. */
export function portalGateCameraSettings(value: unknown): { items: Array<{ id: 'central'|'fire'; label: string; mode: 'hls'|'webrtc'|'snapshot'; url: string }> } {
 const source = obj(value) ? value : {};
 const items = sectionItems(source).flatMap((item) => {
  if ((item.id !== 'central' && item.id !== 'fire') || typeof item.label !== 'string' || !['hls','webrtc','snapshot'].includes(String(item.mode))) return [];
  const url = safePublicUrl(item.url);
  if (!url) return [];
  const id = item.id as 'central' | 'fire';
  return [{ id, label: sanitizePublicText(item.label), mode: item.mode as 'hls'|'webrtc'|'snapshot', url }];
 });
 return { items };
}
