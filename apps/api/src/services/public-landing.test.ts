import test from 'node:test';import assert from 'node:assert/strict';import {canEditLandingSection,validateLandingSectionPayload} from './public-landing.js';
test('role matrix',()=>{assert.equal(canEditLandingSection('ADMIN','revisionNotes'),true);assert.equal(canEditLandingSection('CHAIRMAN','infrastructure'),true);assert.equal(canEditLandingSection('CHAIRMAN','financialNotes'),false);assert.equal(canEditLandingSection('BOARD','agendaProjects'),true);assert.equal(canEditLandingSection('BOARD','budgetApproval'),true);assert.equal(canEditLandingSection('ACCOUNTANT','membershipBudget'),true);assert.equal(canEditLandingSection('ACCOUNTANT','financialNotes'),true);assert.equal(canEditLandingSection('AUDITOR','revisionNotes'),true);assert.equal(canEditLandingSection('GARDENER_MEMBER','announcements'),false);});
test('budget values validation',()=>{assert.doesNotThrow(()=>validateLandingSectionPayload('membershipBudget',{lines:[{id:'x',label:'Дороги',planRub:2,spentRub:null}]}));assert.throws(()=>validateLandingSectionPayload('targetBudget',{lines:[{id:'x',label:'Дороги',planRub:-1,spentRub:null}]}),/INVALID_BUDGET_LINES/);});
test('approved budget requires protocol',()=>{assert.throws(()=>validateLandingSectionPayload('budgetApproval',{approved:true}),/ASSEMBLY_PROTOCOL_REQUIRED/);assert.equal(validateLandingSectionPayload('budgetApproval',{approved:true,protocolDate:'2026-12-15',protocolNumber:'12'}).approved,true);});
test('six access points required',()=>assert.throws(()=>validateLandingSectionPayload('accessPoints',{items:[]}),/INVALID_ACCESS_POINTS/));

test('chairman and board cannot change accountant-only spentRub values',async()=>{
 const {assertLandingRoleConstraints}=await import('./public-landing.js');
 assert.throws(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[{id:'road',spentRub:10}]},{lines:[{id:'road',spentRub:null}]}),/FORBIDDEN:accountant_spent_rub_only/);
 assert.doesNotThrow(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[{id:'road',planRub:200,spentRub:null}]},{lines:[{id:'road',planRub:100,spentRub:null}]}));
 assert.throws(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[]},{lines:[{id:'road',spentRub:50}]}),/FORBIDDEN:cannot_remove_line_with_accountant_actuals/);
 assert.doesNotThrow(()=>assertLandingRoleConstraints('ACCOUNTANT','membershipBudget',{lines:[{id:'road',spentRub:10}]},{lines:[{id:'road',spentRub:null}]}));
});

test('meeting and document sections are role-gated and validated',()=>{
 assert.equal(canEditLandingSection('BOARD','meetings'),true);
 assert.equal(canEditLandingSection('BOARD','documents'),true);
 assert.equal(canEditLandingSection('ACCOUNTANT','documents'),false);
 assert.doesNotThrow(()=>validateLandingSectionPayload('meetings',{items:[{id:'m1',title:'Собрание',body:'Повестка'}]}));
 assert.doesNotThrow(()=>validateLandingSectionPayload('documents',{items:[{id:'d1',title:'Положение',fileName:'polozhenie.txt',category:'other',isPublic:true,showTextPreview:true,extractedText:'Текст',uploadedAt:'2026-12-16T12:00:00+03:00'}]}));
});

test('empty messenger and camera links are accepted after normalization',()=>{
 const messenger=validateLandingSectionPayload('messengerLinks',{items:[{id:'telegram',label:'Telegram',url:'',note:''}]});
 assert.equal((messenger.items as Array<{url:string|null}>)[0]?.url,null);
 const cameras=validateLandingSectionPayload('gateCameras',{items:[{id:'central',label:'Центральные ворота',mode:'hls',url:''},{id:'fire',label:'Пожарные ворота',mode:'hls',url:''}]});
 assert.equal((cameras.items as Array<{url:string}>)[0]?.url,'');
});
test('an unapproved budget accepts a cleared protocol date',()=>{
 const value=validateLandingSectionPayload('budgetApproval',{approved:false,protocolDate:'',protocolNumber:''});
 assert.equal(value.protocolDate,null);
});
test('editor role visibility agrees with server permission checks',()=>{
 assert.equal(canEditLandingSection('BOARD','accountingSummary'),false);
 assert.equal(canEditLandingSection('ACCOUNTANT','accountingSummary'),true);
 assert.equal(canEditLandingSection('AUDITOR','revisionNotes'),true);
 assert.equal(canEditLandingSection('GARDENER_MEMBER','announcements'),false);
});
