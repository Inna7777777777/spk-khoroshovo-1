import {hasPermission,type RoleCode} from '@spk/permissions';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
export const LANDING_SECTIONS=['infrastructure','accessPoints','announcements','messengerLinks','membershipBudget','targetBudget','agendaProjects','budgetApproval','accountingSummary','financialNotes','revisionNotes','meetings','documents','contacts','gateCameras','radioSettings'] as const;
export type LandingSection=(typeof LANDING_SECTIONS)[number];
const PERM:Record<LandingSection,string>={infrastructure:'landing:edit_infrastructure',accessPoints:'landing:edit_access_points',announcements:'landing:edit_announcements',messengerLinks:'landing:edit_messengers',membershipBudget:'landing:edit_projects',targetBudget:'landing:edit_projects',agendaProjects:'landing:edit_projects',budgetApproval:'landing:edit_budget',accountingSummary:'landing:edit_finance',financialNotes:'landing:edit_finance',revisionNotes:'landing:edit_revision',meetings:'meetings:manage',documents:'docs:write',contacts:'landing:edit_messengers',gateCameras:'landing:edit_messengers',radioSettings:'landing:edit_messengers'};
export function canEditLandingSection(role:RoleCode,section:string):boolean{return LANDING_SECTIONS.includes(section as LandingSection)&&(role==='ADMIN'||(role==='ACCOUNTANT'&&(section==='membershipBudget'||section==='targetBudget'))||hasPermission([role],PERM[section as LandingSection] as never));}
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
const rub=(v:unknown)=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0);const safeHttps=(v:unknown)=>{if(v===undefined||v===null)return true;if(typeof v!=='string')return false;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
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
 else if(section==='budgetApproval'){if(typeof normalized.approved!=='boolean')throw Error('INVALID_BUDGET_APPROVAL');if(normalized.approved&&(typeof normalized.protocolDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(normalized.protocolDate)||typeof normalized.protocolNumber!=='string'||!normalized.protocolNumber.trim()))throw Error('ASSEMBLY_PROTOCOL_REQUIRED');}
 else if(section==='accountingSummary'){if(!Array.isArray(normalized.rows)||normalized.rows.length>50||!normalized.rows.every(x=>obj(x)&&Number.isInteger(x.year)&&rub(x.receivedRub)&&rub(x.spentRub)&&rub(x.cashEndRub)))throw Error('INVALID_ACCOUNTING_SUMMARY');}
 else if(section==='financialNotes'){if(typeof normalized.note!=='string'||normalized.note.length>10000)throw Error('INVALID_FINANCIAL_NOTE');}return normalized;
}

export function assertLandingRoleConstraints(role:RoleCode,section:string,next:Record<string,unknown>,previous:unknown):void{
 if(role==='ADMIN'||(section!=='membershipBudget'&&section!=='targetBudget'))return;
 const beforeSection=obj(previous)?previous:{};
 const beforePeriods=obj(beforeSection.periods)?beforeSection.periods:{};
 const afterPeriods=obj(next.periods)?next.periods:{};
 const ids=new Set([...Object.keys(beforePeriods),...Object.keys(afterPeriods),'legacy']);
 const beforeLines:Record<string,unknown>[]=[];
 const afterLines:Record<string,unknown>[]=[];
 for(const periodId of ids){
  const beforePeriod=periodId==='legacy'?beforeSection:(obj(beforePeriods[periodId])?beforePeriods[periodId]:{});
  const afterPeriod=periodId==='legacy'?next:(obj(afterPeriods[periodId])?afterPeriods[periodId]:{});
  const before=obj(beforePeriod)&&Array.isArray(beforePeriod.lines)?beforePeriod.lines:[];
  const after=obj(afterPeriod)&&Array.isArray(afterPeriod.lines)?afterPeriod.lines:[];
  beforeLines.push(...before.filter(obj));afterLines.push(...after.filter(obj));
 }
 const prior=new Map(beforeLines.map(line=>[String(line.id),line]));
 const afterById=new Map(afterLines.map(line=>[String(line.id),line]));
 if(role==='ACCOUNTANT'){
  if(prior.size!==afterById.size||[...prior.keys()].some(id=>!afterById.has(id)))throw Error('FORBIDDEN:accountant_spent_rub_only');
  const stripActuals=(value:unknown):unknown=>Array.isArray(value)?value.map(stripActuals):obj(value)?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='spentRub').map(([key,item])=>[key,stripActuals(item)])):value;
  if(JSON.stringify(stripActuals(beforeSection))!==JSON.stringify(stripActuals(next)))throw Error('FORBIDDEN:accountant_spent_rub_only');
  return;
 }
 if(role!=='CHAIRMAN'&&role!=='BOARD')throw Error('FORBIDDEN:accountant_spent_rub_only');
 for(const [id,line] of afterById){const old=prior.get(id);if((line.spentRub??null)!==(old?.spentRub??null))throw Error('FORBIDDEN:accountant_spent_rub_only');}
 for(const [id,line] of prior){if((line.spentRub??null)!==null&&!afterById.has(id))throw Error('FORBIDDEN:cannot_remove_line_with_accountant_actuals');}
}

export async function savePublicLandingSection(
 prisma: PrismaClient,
 input: { actorId: string; role: RoleCode; section: string; content: Record<string, unknown>; ip?: string },
){
 return prisma.$transaction(async tx=>{
  const previous=await tx.publicLandingSection.findUnique({where:{section:input.section},select:{content:true}});
  assertLandingRoleConstraints(input.role,input.section,input.content,previous?.content??null);
  const saved=await tx.publicLandingSection.upsert({
   where:{section:input.section},
   create:{section:input.section,content:input.content as never,updatedById:input.actorId},
   update:{content:input.content as never,updatedById:input.actorId},
  });
  await appendAuditLog(tx,{actorId:input.actorId,action:'PUBLIC_LANDING_SECTION_UPDATED',entity:'PublicLandingSection',entityId:input.section,meta:{section:input.section,before:previous?.content??null,after:input.content},ip:input.ip});
  return {section:saved.section,content:saved.content,updatedAt:saved.updatedAt};
 });
}
