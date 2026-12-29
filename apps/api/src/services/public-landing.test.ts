import test from 'node:test';import assert from 'node:assert/strict';import {canEditLandingSection,validateLandingSectionPayload,savePublicLandingSection,filterPublicBudgetSections,sanitizePublicLandingContent,assertLandingRoleConstraints,loadPublicLandingDefaults,mergePublicLandingSections} from './public-landing.js';
test('role matrix preserves technical ADMIN boundary and statutory finance roles',()=>{assert.equal(canEditLandingSection('ADMIN','infrastructure'),true);assert.equal(canEditLandingSection('ADMIN','accessPoints'),true);assert.equal(canEditLandingSection('ADMIN','messengerLinks'),true);assert.equal(canEditLandingSection('ADMIN','documents'),true);assert.equal(canEditLandingSection('ADMIN','revisionNotes'),false);assert.equal(canEditLandingSection('ADMIN','budgetApproval'),false);assert.equal(canEditLandingSection('ADMIN','meetings'),false);assert.equal(canEditLandingSection('CHAIRMAN','infrastructure'),true);assert.equal(canEditLandingSection('CHAIRMAN','financialNotes'),false);assert.equal(canEditLandingSection('CHAIRMAN','budgetApproval'),true);assert.equal(canEditLandingSection('BOARD','agendaProjects'),false);assert.equal(canEditLandingSection('BOARD','budgetApproval'),true);assert.equal(canEditLandingSection('ACCOUNTANT','membershipBudget'),true);assert.equal(canEditLandingSection('ACCOUNTANT','budgetApproval'),false);assert.equal(canEditLandingSection('ACCOUNTANT','financialNotes'),true);assert.equal(canEditLandingSection('AUDITOR','revisionNotes'),true);assert.equal(canEditLandingSection('GARDENER_MEMBER','announcements'),false);});
test('landing editor authorization uses all assigned roles, not the selected active role',()=>{
 assert.equal(canEditLandingSection(['USER_NON_MEMBER','CHAIRMAN'],'infrastructure'),true);
 assert.equal(canEditLandingSection(['USER_NON_MEMBER','BOARD'],'budgetApproval'),true);
 assert.equal(canEditLandingSection(['USER_NON_MEMBER','ACCOUNTANT'],'membershipBudget'),true);
 assert.equal(canEditLandingSection(['USER_NON_MEMBER'],'membershipBudget'),false);
  assert.throws(()=>assertLandingRoleConstraints(['USER_NON_MEMBER','BOARD'],'membershipBudget',{lines:[{id:'road',spentRub:20}]},{lines:[{id:'road',spentRub:null}]}),/FORBIDDEN:accountant_spent_rub_only/);
 assert.doesNotThrow(()=>assertLandingRoleConstraints(['USER_NON_MEMBER','ACCOUNTANT'],'membershipBudget',{lines:[{id:'road',spentRub:20}]},{lines:[{id:'road',spentRub:null}]}));
});
test('budget values validation',()=>{assert.doesNotThrow(()=>validateLandingSectionPayload('membershipBudget',{lines:[{id:'x',label:'Дороги',planRub:2,spentRub:null}]}));assert.throws(()=>validateLandingSectionPayload('targetBudget',{lines:[{id:'x',label:'Дороги',planRub:-1,spentRub:null}]}),/INVALID_BUDGET_LINES/);});
test('approved budget requires protocol and an explicit approved-period list',()=>{assert.throws(()=>validateLandingSectionPayload('budgetApproval',{approved:true}),/ASSEMBLY_PROTOCOL_REQUIRED/);assert.throws(()=>validateLandingSectionPayload('budgetApproval',{approved:true,protocolDate:'2026-12-15',protocolNumber:'12'}),/BUDGET_APPROVED_PERIODS_REQUIRED/);assert.equal(validateLandingSectionPayload('budgetApproval',{approved:true,protocolDate:'2026-12-15',protocolNumber:'12',periodIds:['2025-2026']}).approved,true);assert.throws(()=>validateLandingSectionPayload('budgetApproval',{approved:true,protocolDate:'2026-12-15',protocolNumber:'12',periodIds:['draft'] }),/BUDGET_APPROVED_PERIODS_REQUIRED/);});
test('six access points required',()=>assert.throws(()=>validateLandingSectionPayload('accessPoints',{items:[]}),/INVALID_ACCESS_POINTS/));

test('chairman and board cannot change accountant-only spentRub values',async()=>{
 const {assertLandingRoleConstraints}=await import('./public-landing.js');
 assert.throws(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[{id:'road',spentRub:10}]},{lines:[{id:'road',spentRub:null}]}),/FORBIDDEN:accountant_spent_rub_only/);
 assert.throws(()=>assertLandingRoleConstraints('CHAIRMAN','targetBudget',{lines:[{id:'road',spentRub:100}]},{lines:[{id:'road',spentRub:null}]}),/FORBIDDEN:accountant_spent_rub_only/);
 assert.doesNotThrow(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[{id:'road',planRub:200,spentRub:null}]},{lines:[{id:'road',planRub:100,spentRub:null}]}));
 assert.throws(()=>assertLandingRoleConstraints('BOARD','membershipBudget',{lines:[]},{lines:[{id:'road',spentRub:50}]}),/FORBIDDEN:cannot_remove_line_with_accountant_actuals/);
 assert.doesNotThrow(()=>assertLandingRoleConstraints('ACCOUNTANT','membershipBudget',{lines:[{id:'road',spentRub:10}]},{lines:[{id:'road',spentRub:null}]}));
});

test('meeting and document sections are role-gated and validated',()=>{
 assert.equal(canEditLandingSection('BOARD','meetings'),true);
 assert.equal(canEditLandingSection('BOARD','documents'),false);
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

test('saving a landing section writes the section and audit row in one transaction',async()=>{
 const calls:string[]=[];
 const fake={
  $transaction:async (callback:(tx:unknown)=>Promise<unknown>)=>{
   calls.push('transaction:start');
   const tx={
    publicLandingSection:{
     findUnique:async()=>{calls.push('section:read');return {content:{note:'before'}};},
     upsert:async()=>{calls.push('section:upsert');return {section:'financialNotes',content:{note:'after'},updatedAt:new Date('2026-12-19T00:00:00Z')};},
    },
    auditLog:{create:async({data}:{data:Record<string,unknown>})=>{calls.push('audit:insert');assert.equal(data.action,'PUBLIC_LANDING_SECTION_UPDATED');return {id:'audit-1'};}},
   };
   const result=await callback(tx);
   calls.push('transaction:commit');
   return result;
  },
 } as unknown as import('@spk/db').PrismaClient;
 const result=await savePublicLandingSection(fake,{actorId:'admin-1',role:'ACCOUNTANT',section:'financialNotes',content:{note:'after'},ip:'127.0.0.1'});
 assert.equal(result.section,'financialNotes');
 assert.deepEqual(calls,['transaction:start','section:read','section:upsert','audit:insert','transaction:commit']);
});

test('public contacts expose only the explicitly approved chair identity and cooperative requisites',()=>{
 const sanitized=sanitizePublicLandingContent({}).content;
 assert.deepEqual(sanitized.contacts,{items:[{id:'chair',role:'Председатель правления',fullName:'Ляхова Анастасия Михайловна',email:'spk_horoshovo-1@mail.ru',ogrn:'1167746829579',inn:'7720352009',kpp:'772401001'}]});
});

test('unapproved budget amounts are removed from the public payload',()=>{
 const filtered=filterPublicBudgetSections({
  budgetApproval:{approved:false,protocolDate:null,protocolNumber:'',periodIds:[]},
  membershipBudget:{totalPlanRub:999,internalNote:'do not expose',periods:{'2025-2026':{periodId:'2025-2026',label:'2025–2026 гг.',ownerPlots:267,months:12,yearTotalRub:1200,periodTotalRub:1200,monthTotalRub:100,perPlotPeriodRub:4.49,privateNote:'private',lines:[{id:'road',label:'Дороги',planRub:100,spentRub:null,privatePlotNumber:'123'}],published:true}}},
  targetBudget:{periods:{'2025-2026':{periodId:'2025-2026',lines:[{id:'gate',label:'Ворота',planRub:50,spentRub:null}],published:true}}},
 });
 assert.deepEqual(filtered.membershipBudget.periods['2025-2026']!.lines,[]);
 assert.equal(filtered.membershipBudget.periods['2025-2026']!.published,false);
 assert.equal(filtered.budgetTotals.membership['2025-2026']!.planRub,null);
 assert.equal(filtered.published,false);
});

test('only protocol-approved budget periods are exposed publicly',()=>{
 const filtered=filterPublicBudgetSections({
  budgetApproval:{approved:true,protocolDate:'2026-12-15',protocolNumber:'12',periodIds:['2025-2026']},
  membershipBudget:{periods:{
   '2025-2026':{periodId:'2025-2026',lines:[{id:'road',label:'Дороги',planRub:100,spentRub:null}]},
   '2026-2027':{periodId:'2026-2027',lines:[{id:'gate',label:'Ворота',planRub:200,spentRub:null}]},
  }},
  targetBudget:{periods:{
   '2025-2026':{periodId:'2025-2026',lines:[{id:'lights',label:'Освещение',planRub:40,spentRub:null}]},
   '2026-2027':{periodId:'2026-2027',lines:[{id:'road',label:'Дороги',planRub:60,spentRub:null}]},
  }},
 });
 assert.equal(filtered.membershipBudget.periods['2025-2026']!.published,true);
 assert.equal(filtered.membershipBudget.periods['2026-2027']!.published,false);
 assert.deepEqual(filtered.membershipBudget.periods['2026-2027']!.lines,[]);
 assert.equal(filtered.targetBudget.periods['2025-2026']!.published,true);
 assert.equal(filtered.targetBudget.periods['2026-2027']!.published,false);
 assert.equal(filtered.published,true);
});

test('public landing payload never exposes gate camera stream settings',()=>{
 const sanitized=sanitizePublicLandingContent({
  gateCameras:{items:[{id:'central',url:'https://camera.example.test/live.m3u8'}]},
  organization:{name:'СПК Хорошово-1'},
  legal:{fullName:'СПК Хорошово-1'},
  location:{address:'private street address'},
  territoryStats:{plotAddresses:['private plot address']},
  financialNotes:{note:'Историческая сверка. Контакт: Иван Иванов, +7 900 000-00-00.'},
  accountingSummary:{rows:[{year:2025,receivedRub:100,spentRub:80,cashEndRub:20,privateNote:'owner debt'}]},
   infrastructure:{items:[{id:'plot-12',title:'Освещение',status:'ok',stateLabel:'В работе',detail:'Линия освещения',privatePlotNumber:'12',ownerName:'Иван Иванов'}]},
   accessPoints:{items:[{id:'home-address',name:'Ворота',detail:'Въезд',lat:55.1,lon:37.2,approximate:true,privateAddress:'ул. Частная, 1'}]},
   announcements:{items:[{id:'notice-1',title:'Объявление',body:'Контакт: Иван Иванов, +7 900 000-00-00.',publishedAt:'2026-12-20',pinned:true,privateNote:'do not expose'}]},
   documents:[{id:'doc-public',title:'Устав',fileName:'ustav.pdf',path:'https://raw.githubusercontent.com/example/ustav.pdf',isPublic:true,showTextPreview:true,extractedText:'Иван Иванов, +7 900 000-00-00',privateNote:'do not expose'},{id:'doc-private',title:'Личное дело',fileName:'private.pdf',path:'data/private.pdf',isPublic:false}],
  contacts:{items:[{id:'chair',role:'Иванов Иван Иванович',phone:'+7 900 000-00-00',email:'public@example.invalid'},{id:'board',role:'Петров Пётр',phone:'8 999 111-22-33',email:'personal@example.test'}]},
  localHelpers:[{id:'snow',role:'Иванов Иван Иванович',contact:'+7 900 000-00-00',note:'Номер: 8 999 111-22-33',ownerName:'Иванов'}],
  messengerLinks:{items:[{id:'telegram',label:'Telegram',url:'https://t.me/SPK_Khoroshovo_1'},{id:'telegram-bot',label:'Telegram bot',url:'https://t.me/SPK_Khoroshovo_1_bot'},{id:'max',label:'MAX',url:'https://max.ru/cooperative?access_token=secret',botUrl:'https://max.ru/bot?token=secret',privateToken:'do not expose'}]},
  revisionNotes:{items:[{title:'internal review',body:'not public'}]},
  radioSettings:{playlistUrl:'https://music.yandex.ru/users/private/playlist/1'},
  agendaProjects:{items:[{title:'draft',body:'internal'}]},
  budgetApproval:{approved:false,protocolDate:null,protocolNumber:'',periodIds:[]},
  membershipBudget:{periods:{}},
  targetBudget:{periods:{}},
 });
 assert.equal('gateCameras' in sanitized.content,false);
 assert.equal('organization' in sanitized.content,false);
 assert.equal('legal' in sanitized.content,false);
 assert.equal('location' in sanitized.content,false);
 assert.equal('territoryStats' in sanitized.content,false);
 assert.equal('financialNotes' in sanitized.content,false);
 assert.equal('revisionNotes' in sanitized.content,false);
 assert.equal('radioSettings' in sanitized.content,false);
 assert.equal('agendaProjects' in sanitized.content,false);
 assert.equal('budgetApproval' in sanitized.content,false);
 assert.equal('accountingSummary' in sanitized.content,false);
 assert.equal('financialNotes' in sanitized.content,false);
 assert.deepEqual(sanitized.content.accountingSummaryGirBo,[{year:2025,receivedRub:100,spentRub:80,cashEndRub:20}]);
  const infrastructure=(sanitized.content.infrastructure as {items:Array<Record<string,unknown>>}).items;
  assert.deepEqual(infrastructure[0],{id:'infrastructure-1',title:'Освещение',status:'ok',stateLabel:'В работе',detail:'Линия освещения'});
  const accessPoints=(sanitized.content.accessPoints as {items:Array<Record<string,unknown>>}).items;
  assert.equal(accessPoints[0]!.id,'access-point-1');
  assert.equal('privateAddress' in accessPoints[0]!,false);
  const announcements=(sanitized.content.announcements as {items:Array<Record<string,unknown>>}).items;
  assert.equal(announcements[0]!.body?.toString().includes('Иван Иванов'),false);
  assert.equal('privateNote' in announcements[0]!,false);
  const documents=(sanitized.content.documents as {items:Array<Record<string,unknown>>}).items;
  assert.equal(documents.length,1);
  assert.equal(documents[0]!.extractedText?.toString().includes('Иван Иванов'),false);
  assert.equal('privateNote' in documents[0]!,false);
 const publicAccountingNote=sanitized.content.accountingNote as string;
 assert.equal(publicAccountingNote.includes('Иван Иванов'),false);
 assert.equal(publicAccountingNote.includes('+7'),false);
 assert.deepEqual(sanitized.content.contacts,{items:[{id:'chair',role:'Председатель правления',fullName:'Ляхова Анастасия Михайловна',email:'spk_horoshovo-1@mail.ru',ogrn:'1167746829579',inn:'7720352009',kpp:'772401001'},{id:'board',role:'Правление'}]});
 const publicMessengerItems=(sanitized.content.messengerLinks as {items:Array<{id:string}>}).items;
 assert.deepEqual(publicMessengerItems.map(item=>item.id),['telegram','max']);
  const maxLink=(sanitized.content.messengerLinks as {items:Array<Record<string,unknown>>}).items.find(item=>item.id==='max')!;
  assert.equal(maxLink.url,null);
  assert.equal('botUrl' in maxLink,false);
 const helpers=(sanitized.content.localHelpers as {items:Array<Record<string,unknown>>}).items;
 assert.equal(helpers[0]!.role,'Сервис кооператива');
 assert.equal(helpers[0]!.contact,'Контакт через правление');
 assert.equal(helpers[0]!.note,'Номер: контакт через правление');
});


test('public text strips Russian full names written with initials in either order',()=>{
 const sanitized=sanitizePublicLandingContent({
  financialNotes:{note:'Ответственный: Иванов И.И. и Петрова А. Б.'},
  announcements:{items:[{title:'Сведения',body:'Подписал: И. И. Иванов; согласовала Петрова А.Б.'}]},
  documents:{items:[{id:'public',title:'Документ',fileName:'doc.txt',category:'other',isPublic:true,showTextPreview:true,extractedText:'Выдал: Иванов И. И.',uploadedAt:'2026-12-24'}]},
 });
 const values=[sanitized.content.accountingNote,(sanitized.content.announcements as {items:Array<{body:string}>}).items[0]?.body,(sanitized.content.documents as {items:Array<{extractedText:string}>}).items[0]?.extractedText].join(' ');
 assert.doesNotMatch(values,/Иванов|Петрова|И\.\s*И\.|А\.\s*Б\./);
});


test('public landing never exposes gate camera streams, while portal projection returns only safe HTTPS streams', async()=>{
 const {portalGateCameraSettings}=await import('./public-landing.js');
 const source={items:[{id:'central',label:'Центральные ворота',mode:'hls',url:'https://video.example.org/live.m3u8'},{id:'fire',label:'Пожарные ворота',mode:'snapshot',url:'https://video.example.org/fire.jpg?token=secret'}]};
 assert.equal('gateCameras' in sanitizePublicLandingContent({gateCameras:source}).content,false);
 assert.deepEqual(portalGateCameraSettings(source),{items:[{id:'central',label:'Центральные ворота',mode:'hls',url:'https://video.example.org/live.m3u8'}]});
 assert.deepEqual(portalGateCameraSettings(null),{items:[]});
});

test('public landing defaults are loaded from bundled static data and use a same-origin charter URL',()=>{
 const defaults=loadPublicLandingDefaults();
 assert.equal(defaults.organization,'СПК «ХОРОШОВО-1»');
 assert.equal((defaults.territoryStats as Record<string,unknown>).plannedPlots,283);
 assert.equal((defaults.territoryStats as Record<string,unknown>).ownedPlots,267);
 assert.equal((defaults.territoryStats as Record<string,unknown>).unownedPlots,16);
 assert.equal((defaults.accessPoints as {items:unknown[]}).items.length,6);
 assert.ok((defaults.infrastructure as {items:unknown[]}).items.length>0);
 const documents=(defaults.documents as {items:Array<Record<string,unknown>>}).items;
 const charter=documents.find(document=>document.id==='ustav-current');
 assert.equal(charter?.path,'/docs/ustav-spk-khoroshovo-1.pdf');
 assert.equal(String(charter?.path).includes('github.com'),false);
 const summary=defaults.charterSummary as {title?:string;pdfPath?:string;sections?:Array<{id:string;reference:string}>};
 assert.equal(summary.title,'Важные положения зарегистрированного Устава СПК «Хорошово-1»');
 assert.equal(summary.pdfPath,'/docs/ustav-spk-khoroshovo-1.pdf');
 assert.ok((summary.sections?.length??0)>=5);
 assert.ok(summary.sections?.some(section=>section.id==='general-assembly'&&section.reference.includes('10.')));
 assert.ok(summary.sections?.some(section=>section.id==='finance-control'&&section.reference.includes('13.')));
});
test('explicitly empty saved public sections stay empty instead of restoring bundled defaults',()=>{
 const loadedDefaults=loadPublicLandingDefaults();
 const defaults={...loadedDefaults,documents:{items:(loadedDefaults.documents as {items:Array<Record<string,unknown>>}).items.filter(item=>item.id!=='personal-data-policy')}};
 const merged=mergePublicLandingSections(defaults,[
  {section:'announcements',content:{items:[]}},
  {section:'infrastructure',content:{items:[]}},
  {section:'accessPoints',content:{items:[]}},
  {section:'messengerLinks',content:{items:[]}},
  {section:'documents',content:{items:[]}},
 ]);
 assert.deepEqual(merged.announcements,{items:[]});
 assert.deepEqual(merged.infrastructure,{items:[]});
 assert.deepEqual(merged.accessPoints,{items:[]});
 assert.deepEqual(merged.messengerLinks,{items:[]});
 assert.deepEqual(merged.documents,{items:[]});
 assert.deepEqual(merged.contacts,defaults.contacts);
});

test('public landing keeps verified payment requisites when stored announcements are empty or incomplete',()=>{
 const defaults={announcements:[{id:'payment-details',kind:'payment-details',paymentDetails:[{label:'Р/с',value:'40703810663070000020'},{label:'Банк',value:'Московский РФ АО «Россельхозбанк» г. Москва'},{label:'К/с',value:'30101810045250000430'},{label:'БИК',value:'044525430'}]}]};
 const empty=mergePublicLandingSections(defaults,[{section:'announcements',content:{items:[]}}]);
 assert.deepEqual((empty.announcements as {items:Array<{id:string}>}).items.map(item=>item.id),['payment-details']);
 const incomplete=mergePublicLandingSections(defaults,[{section:'announcements',content:{items:[{id:'notice-1',title:'Объявление'}]}}]);
 assert.deepEqual((incomplete.announcements as {items:Array<{id:string}>}).items.map(item=>item.id),['notice-1','payment-details']);
 const complete=mergePublicLandingSections(defaults,[{section:'announcements',content:{items:[{id:'payment-details',kind:'payment-details',paymentDetails:[{label:'Р/с',value:'new1'},{label:'Банк',value:'new2'},{label:'К/с',value:'new3'},{label:'БИК',value:'new4'}]}]}}]);
 assert.equal((complete.announcements as {items:Array<{paymentDetails?:Array<{value:string}>}>}).items[0]!.paymentDetails![0]!.value,'new1');
});


test('the public personal-data policy remains visible when the saved document list is empty',()=>{
 const defaults=loadPublicLandingDefaults();
 const merged=mergePublicLandingSections(defaults,[{section:'documents',content:{items:[]}}]);
 const documents=(merged.documents as {items:Array<Record<string,unknown>>}).items;
 assert.deepEqual(documents.map(item=>item.id),['personal-data-policy']);
 assert.equal(documents[0]?.isPublic,true);
 assert.equal(documents[0]?.path,'personal-data-policy.html');
});

test('the saved public personal-data policy is retained without duplicating the bundled policy',()=>{
 const defaults=loadPublicLandingDefaults();
 const saved={id:'personal-data-policy',title:'Политика обработки персональных данных — актуальная версия',fileName:'personal-data-policy.html',path:'personal-data-policy.html',category:'privacy',isPublic:true};
 const merged=mergePublicLandingSections(defaults,[{section:'documents',content:{items:[saved,{id:'custom-doc',title:'Положение',fileName:'polozhenie.pdf',path:'polozhenie.pdf',category:'other',isPublic:true}]}}]);
 const documents=(merged.documents as {items:Array<Record<string,unknown>>}).items;
 assert.equal(documents.filter(item=>item.id==='personal-data-policy').length,1);
 assert.equal(documents.find(item=>item.id==='personal-data-policy')?.title,saved.title);
 assert.ok(documents.some(item=>item.id==='custom-doc'));
});
