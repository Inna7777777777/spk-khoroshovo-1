import {hasPermission,type RoleCode} from '@spk/permissions';
export const LANDING_SECTIONS=['infrastructure','accessPoints','announcements','messengerLinks','membershipBudget','targetBudget','agendaProjects','budgetApproval','accountingSummary','financialNotes','revisionNotes','meetings','documents'] as const;
export type LandingSection=(typeof LANDING_SECTIONS)[number];
const PERM:Record<LandingSection,string>={infrastructure:'landing:edit_infrastructure',accessPoints:'landing:edit_access_points',announcements:'landing:edit_announcements',messengerLinks:'landing:edit_messengers',membershipBudget:'landing:edit_projects',targetBudget:'landing:edit_projects',agendaProjects:'landing:edit_projects',budgetApproval:'landing:edit_budget',accountingSummary:'landing:edit_finance',financialNotes:'landing:edit_finance',revisionNotes:'landing:edit_revision',meetings:'meetings:manage',documents:'docs:write'};
export function canEditLandingSection(role:RoleCode,section:string):boolean{return LANDING_SECTIONS.includes(section as LandingSection)&&hasPermission([role],PERM[section as LandingSection] as never);}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);const rub=(v:unknown)=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0);
function lines(v:unknown):boolean{return Array.isArray(v)&&v.length<=500&&v.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.label==='string'&&!!x.label.trim()&&rub(x.planRub)&&rub(x.spentRub)&&(x.note===undefined||typeof x.note==='string'));}
export function validateLandingSectionPayload(section:string,payload:unknown):Record<string,unknown>{
 if(!LANDING_SECTIONS.includes(section as LandingSection))throw Error('INVALID_LANDING_SECTION');if(!obj(payload))throw Error('INVALID_LANDING_CONTENT');if(JSON.stringify(payload).length>200000)throw Error('LANDING_CONTENT_TOO_LARGE');
 if(section==='membershipBudget'||section==='targetBudget'){if(!lines(payload.lines))throw Error('INVALID_BUDGET_LINES');}
 else if(section==='infrastructure'){if(!Array.isArray(payload.items)||payload.items.length>100||!payload.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.title==='string'&&['ok','seasonal','warning','pending'].includes(String(x.status))&&typeof x.stateLabel==='string'&&typeof x.detail==='string'))throw Error('INVALID_INFRASTRUCTURE');}
 else if(section==='accessPoints'){if(!Array.isArray(payload.items)||payload.items.length!==6||!payload.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.detail==='string'))throw Error('INVALID_ACCESS_POINTS');}
 else if(section==='messengerLinks'){if(!Array.isArray(payload.items)||payload.items.length>4||!payload.items.every(x=>obj(x)&&['max','whatsapp','vk','telegram'].includes(String(x.id))&&typeof x.label==='string'&&(x.url===null||(typeof x.url==='string'&&/^https:\/\//.test(x.url)))&&typeof x.note==='string'))throw Error('INVALID_MESSENGER_LINKS');}
 else if(['announcements','agendaProjects','revisionNotes','meetings'].includes(section)){if(!Array.isArray(payload.items)||payload.items.length>200||!payload.items.every(x=>obj(x)&&typeof x.title==='string'&&!!x.title.trim()&&typeof x.body==='string'&&x.body.length<=10000))throw Error('INVALID_PUBLIC_ITEMS');}
 else if(section==='documents'){if(!Array.isArray(payload.items)||payload.items.length>200||!payload.items.every(x=>obj(x)&&typeof x.id==='string'&&typeof x.title==='string'&&typeof x.fileName==='string'&&typeof x.category==='string'&&typeof x.isPublic==='boolean'&&typeof x.showTextPreview==='boolean'&&typeof x.extractedText==='string'&&x.extractedText.length<=200000&&typeof x.uploadedAt==='string'))throw Error('INVALID_PUBLIC_DOCUMENTS');}\n else if(section==='budgetApproval'){if(typeof payload.approved!=='boolean')throw Error('INVALID_BUDGET_APPROVAL');if(payload.approved&&(typeof payload.protocolDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(payload.protocolDate)||typeof payload.protocolNumber!=='string'||!payload.protocolNumber.trim()))throw Error('ASSEMBLY_PROTOCOL_REQUIRED');}
 else if(section==='accountingSummary'){if(!Array.isArray(payload.rows)||payload.rows.length>50||!payload.rows.every(x=>obj(x)&&Number.isInteger(x.year)&&rub(x.receivedRub)&&rub(x.spentRub)&&rub(x.cashEndRub)))throw Error('INVALID_ACCOUNTING_SUMMARY');}
 else if(section==='financialNotes'){if(typeof payload.note!=='string'||payload.note.length>10000)throw Error('INVALID_FINANCIAL_NOTE');}return payload;
}

export function assertLandingRoleConstraints(role:RoleCode,section:string,next:Record<string,unknown>,previous:unknown):void{
 if(role==='ADMIN'||(section!=='membershipBudget'&&section!=='targetBudget')||(role!=='CHAIRMAN'&&role!=='BOARD'))return;
 const before=obj(previous)&&Array.isArray(previous.lines)?previous.lines:[];
 const prior=new Map(before.filter(obj).map(line=>[String(line.id),line.spentRub]));
 const after=Array.isArray(next.lines)?next.lines:[];
 const afterIds=new Set(after.filter(obj).map(line=>String(line.id)));
 for(const line of after){if(!obj(line))continue;const old=prior.get(String(line.id))??null;if((line.spentRub??null)!==old)throw Error('FORBIDDEN:accountant_spent_rub_only');}
 for(const line of before){if(obj(line)&&(line.spentRub??null)!==null&&!afterIds.has(String(line.id)))throw Error('FORBIDDEN:cannot_remove_line_with_accountant_actuals');}
}
