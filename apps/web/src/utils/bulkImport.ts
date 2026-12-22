export type ImportSectionKey = 'infrastructure'|'announcements'|'meetings'|'agendaProjects'|'accessPoints'|'revisionNotes'|'membershipBudget'|'targetBudget'|'documents';
export type ImportWarning = { code:string; message:string };
export type ImportedDocument = { id:string; title:string; fileName:string; path:string; category:string; isPublic:boolean; showTextPreview:boolean; extractedText:string; uploadedAt:string };
export type BulkImportResult = { sections:Record<string,unknown>; document?:ImportedDocument; warnings:ImportWarning[]; sourceName:string; sha256:string };
const HEADINGS = [
  { key:'infrastructure', names:['Инфраструктура'] },
  { key:'announcements', names:['Объявления'] },
  { key:'meetings', names:['Собрания'] },
  { key:'agendaProjects', names:['Повестка'] },
  { key:'accessPoints', names:['Точки доступа'] },
  { key:'revisionNotes', names:['Ревизия'] },
  { key:'membershipBudget', names:['Членская смета','Смета членских взносов','Членский бюджет'] },
  { key:'targetBudget', names:['Целевая смета','Смета целевых взносов','Целевой бюджет'] },
] as const;
const asArrayBuffer = (value:Uint8Array):ArrayBuffer => value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength) as ArrayBuffer;
const clean = (value:unknown) => String(value ?? '').replace(/\u0000/g,'').trim();
function decodeEntities(value:string):string { return value.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))); }
function xmlText(xml:string):string { return decodeEntities(xml.replace(/<w:tab\b[^>]*\/>/g,'\t').replace(/<w:br\b[^>]*\/>/g,'\n').replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'')).replace(/[ \t]+\n/g,'\n').trim(); }
async function unzipText(buffer:ArrayBuffer, wanted:string):Promise<string> {
  const bytes=new Uint8Array(buffer); const view=new DataView(buffer); let offset=0;
  while(offset+30<bytes.length) {
    if(view.getUint32(offset,true)===0x02014b50) { offset+=46; continue; }
    if(view.getUint32(offset,true)!==0x04034b50) { offset++; continue; }
    const method=view.getUint16(offset+8,true), compressed=view.getUint32(offset+18,true), nameLen=view.getUint16(offset+26,true), extraLen=view.getUint16(offset+28,true);
    const name=new TextDecoder().decode(bytes.slice(offset+30,offset+30+nameLen));
    const start=offset+30+nameLen+extraLen;
    if(name===wanted) {
      const part=bytes.slice(start,start+compressed);
      if(method===0)return new TextDecoder().decode(part);
      if(method===8 && typeof DecompressionStream!=='undefined') {
        const stream=new Blob([asArrayBuffer(part)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(stream).text();
      }
      throw new Error('Неподдерживаемый метод сжатия внутри Office-файла.');
    }
    offset=start+compressed;
  }
  throw new Error('В архиве не найден текстовый раздел '+wanted);
}
export function parseCsv(text:string, delimiterOverride?:string):Record<string,unknown>[] {
  const first=text.split(/\r?\n/,1)[0]??''; const delimiter=delimiterOverride??((first.match(/;/g)?.length??0)>(first.match(/,/g)?.length??0)?';':',');
  const rows:string[][]=[]; let row:string[]=[], cell='', quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){row.push(cell.trim());cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=c;}
  row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  const headers=(rows.shift()??[]).map(v=>v.toLocaleLowerCase('ru-RU'));
  return rows.map(values=>Object.fromEntries(headers.map((h,i)=>[h,values[i]??''])));
}
const headerValue=(row:Record<string,unknown>, patterns:RegExp[])=>{const key=Object.keys(row).find(k=>patterns.some(p=>p.test(k)));return key===undefined?undefined:row[key];};
const numOrNull=(v:unknown):number|null=>{const s=clean(v).replace(/\s/g,'').replace(',','.').replace(/[₽р]/gi,'');if(!s)return null;const n=Number(s);return Number.isFinite(n)?n:null;};
export function parseBudgetRows(rows:Record<string,unknown>[], role:string):{lines:Array<Record<string,unknown>>;warnings:ImportWarning[];ownerPlots:number} {
  const warnings:ImportWarning[]=[]; const canActual=role==='ACCOUNTANT'||role==='ADMIN';
  const declaredPlots=rows.map(row=>numOrNull(headerValue(row,[/количеств.*участ|участ.*количеств|число участ|owner.?plots|plot.?count/i]))).find(value=>value!==null&&Number.isInteger(value)&&value>0);
  const ownerPlots=declaredPlots??267;
  const hasPersonalData=(value:string)=>/(?:\\+7|8)[\\s(\\-]*\\d{3}[)\\s\\-]*\\d{3}[\\s\\-]*\\d{2}[\\s\\-]*\\d{2}|[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i.test(value)||/\\b[А-ЯЁ][а-яё-]+\\s+[А-ЯЁ][а-яё-]+(?:\\s+[А-ЯЁ][а-яё-]+)?\\b/.test(value)||/\\b(?:ул\\.?|улица|дом|д\\.)\\s*\\S+/i.test(value);
  const lines=rows.map((row,index)=>{
    const label=clean(headerValue(row,[/статья|наимен|назван|расход|работ/i,/^article$/i,/^name$/i])) || 'Статья '+(index+1);
    const monthRub=numOrNull(headerValue(row,[/за месяц|месячн|monthly|month/i]));
    const yearRub=numOrNull(headerValue(row,[/за год|годов|annual|year/i]));
    const periodRub=numOrNull(headerValue(row,[/17 мес|17 месяц|за период|period|итого/i]));
    const plan=numOrNull(headerValue(row,[/план|смета|plan/i])) ?? yearRub ?? periodRub ?? monthRub;
    const rawFact=headerValue(row,[/факт|исполн|actual|spent/i]);
    const fact=numOrNull(rawFact);
    const note=clean(headerValue(row,[/примеч|коммент|note|описан/i]));
    const status=clean(headerValue(row,[/статус|status/i]));
    if(hasPersonalData(label)||hasPersonalData(note)||hasPersonalData(status)){warnings.push({code:'PERSONAL_DATA_ROW_SKIPPED',message:'Строка с возможными персональными данными исключена из публичной сметы.'});return null;}
    const line:Record<string,unknown>={id:'import-'+index+'-'+label.toLowerCase().replace(/[^a-zа-я0-9]+/gi,'-'),label,planRub:plan,monthRub,yearRub,periodRub,spentRub:canActual?fact:null,note,status};
    if(!canActual && clean(rawFact))warnings.push({code:'FACT_SKIPPED',message:'Факт для «'+label+'» пропущен: право внесения spentRub есть только у ACCOUNTANT и ADMIN.'});
    return line;
  }).filter((line):line is Record<string,unknown>=>line!==null);
  return {lines,warnings,ownerPlots};
}
export function detectPersonalData(text:string):ImportWarning[] {
  const patterns:[string,RegExp,string][]=[
    ['RU_PHONE',/(?<!\d)(?:\+7|8)[\s(\-]*\d{3}[)\s\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}(?!\d)/g,'Обнаружен возможный телефон РФ.'],
    ['EMAIL',/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'Обнаружен адрес электронной почты.'],
    ['PASSPORT',/(?<!\d)\d{2}\s?\d{2}\s?\d{6}(?!\d)/g,'Обнаружена последовательность, похожая на серию и номер паспорта.'],
    ['BANK_CARD',/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g,'Обнаружен возможный номер банковской карты или счёта физлица.'],
    ['BANK_ACCOUNT',/(?<!\d)\d{20}(?!\d)/g,'Обнаружен возможный номер банковского счёта физлица.'],
  ];
  return patterns.filter(([,re])=>re.test(text)).map(([code,,message])=>({code,message}));
}
export function splitSections(text:string,role='RESIDENT'):Record<string,unknown> {
  const sections:Record<string,unknown>={};
  const lines=text.split(/\r?\n/); let active:string|null=null; let buffer:string[]=[];
  const flush=()=>{if(!active)return;const body=buffer.join('\n').trim();const title=HEADINGS.find(h=>h.key===active)?.names[0]??active;
    if(active==='infrastructure')sections[active]={items:[{id:'import-infrastructure',title,status:'pending',stateLabel:'Требует проверки',detail:body}]};
    else if(active==='accessPoints')sections[active]={items:buffer.map(line=>line.trim()).filter(Boolean).map((line,index)=>{const parts=line.split(/\s+[—–-]\s+|:\s*/);return {id:'import-access-'+index,name:parts[0]??line,detail:parts.slice(1).join(' — ')||line};})};
    else if(active==='membershipBudget'||active==='targetBudget') {
      const rows=buffer.map(line=>line.trim()).filter(Boolean).map(line=>{const parts=line.split(/\t+|\s{2,}|[;|]/).map(value=>value.trim()).filter(Boolean);return {name:parts[0]??'',plan:parts[1]??'',actual:parts[2]??'',note:parts.slice(3).join(' ')};}).filter(row=>row.name&&!/^(?:статья|наименование|расход)$/i.test(row.name));
      const parsed=parseBudgetRows(rows,role); sections[active]={lines:parsed.lines,ownerPlots:parsed.ownerPlots};
    }
    else sections[active]={items:[{id:'import-'+active,title,body}]};
  };
  for(const line of lines){const heading=HEADINGS.find(h=>h.names.some(n=>new RegExp('^\\s{0,3}#{0,3}\\s*'+n+'\\s*:?\\s*$','i').test(line)));if(heading){flush();active=heading.key;buffer=[];}else if(active)buffer.push(line);}
  flush(); return sections;
}
function moscowNow():string { return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T')+'+03:00'; }
async function extractPdfText(buffer:ArrayBuffer):Promise<string> {
  const raw=new TextDecoder('latin1').decode(buffer);
  const streams:string[]=[];
  const re=/stream\r?\n([\s\S]*?)\r?\nendstream/g; let match:RegExpExecArray|null;
  while((match=re.exec(raw))!==null) {
    const start=match.index+match[0].indexOf(match[1]);
    const bytes=new Uint8Array(buffer.slice(start,start+match[1].length));
    const header=raw.slice(Math.max(0,match.index-300),match.index);
    if(/FlateDecode/.test(header) && typeof DecompressionStream!=='undefined') {
      try { const stream=new Blob([asArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('deflate')); streams.push(await new Response(stream).text()); } catch { /* retain other readable streams */ }
    } else streams.push(match[1]);
  }
  const source=streams.join('\n')+'\n'+raw;
  const literal=[...source.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map(m=>m[1].replace(/\\n/g,'\n').replace(/\\r/g,'\n').replace(/\\([()\\])/g,'$1'));
  const arrays=[...source.matchAll(/\[((?:[^\]]|\\.)*)\]\s*TJ/g)].flatMap(m=>[...m[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map(x=>x[1]));
  return [...literal,...arrays].join('\n').replace(/\u0000/g,'').trim();
}
export async function parseBulkFile(file:File,role='RESIDENT',recognize?: (file:File)=>Promise<{text:string;pagesCount:number;engine:string}>):Promise<BulkImportResult> {
  const name=file.name; const ext=name.split('.').pop()?.toLowerCase()??''; const warnings:ImportWarning[]=[]; let text=''; let sections:Record<string,unknown>={}; let document:ImportedDocument|undefined;
  if(file.size>15*1024*1024)throw new Error('Максимальный размер файла — 15 МБ.');
  const expectedMime:Record<string,string>={csv:'text/csv',tsv:'text/tab-separated-values',json:'application/json',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
  if(expectedMime[ext]&&file.type!==expectedMime[ext])throw new Error('MIME-тип файла не соответствует расширению.');
  if(!expectedMime[ext]&&!['txt','md'].includes(ext))throw new Error('Формат файла не поддерживается.');
  if(!globalThis.crypto?.subtle)throw new Error('SHA-256 недоступен в этом браузере или контексте.');
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const sha256=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('');
  if(ext==='txt'||ext==='md') text=await file.text();
  else if(ext==='docx') text=xmlText(await unzipText(await file.arrayBuffer(),'word/document.xml'));
  else if(ext==='xlsx') {
    const xml=await unzipText(await file.arrayBuffer(),'xl/worksheets/sheet1.xml');
    const shared=await unzipText(await file.arrayBuffer(),'xl/sharedStrings.xml').catch(()=> '');
    const strings=[...shared.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m=>decodeEntities(m[1]));
    const rows=[...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(m=>[...m[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map(c=>{const value=c[2].match(/<v>([\s\S]*?)<\/v>/)?.[1]??'';if(/t="s"/.test(c[1]))return strings[Number(value)]??'';const inline=c[2].match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/);return inline?decodeEntities(inline[1]):decodeEntities(value);}));
    const headers=rows.shift()??[]; const objects=rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??''])));
    const budget=parseBudgetRows(objects,role); warnings.push(...budget.warnings); sections={membershipBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots},targetBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots}};
    text=objects.map(o=>Object.values(o).join('\t')).join('\n');
  }
  else if(ext==='csv'||ext==='tsv') { const rows=parseCsv(await file.text(),ext==='tsv'?'\t':undefined); const budget=parseBudgetRows(rows,role);warnings.push(...budget.warnings);sections={membershipBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots},targetBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots}};text=rows.map(r=>Object.values(r).join('\t')).join('\n'); }
  else if(ext==='json') {
    const parsed=JSON.parse(await file.text()) as Record<string,unknown>;
    sections=parsed.sections&&typeof parsed.sections==='object'?parsed.sections as Record<string,unknown>:parsed;
    const raw=Array.isArray(parsed)?parsed:Array.isArray(parsed.rows)?parsed.rows:Array.isArray(parsed.lines)?parsed.lines:null;
    if(raw){const budget=parseBudgetRows(raw as Record<string,unknown>[],role);warnings.push(...budget.warnings);sections={membershipBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots},targetBudget:{lines:budget.lines,ownerPlots:budget.ownerPlots}};text=JSON.stringify(raw);}
  }
  else if(ext==='pdf') {
    text=await extractPdfText(await file.arrayBuffer());
    if(!text.trim()) {
      if(!recognize)throw new Error('Для распознавания скана требуется подключение к серверному OCR.');
      const ocr=await recognize(file); text=ocr.text;
      if(!text.trim())warnings.push({code:'OCR_EMPTY',message:'OCR завершился, но текст распознать не удалось. Проверь качество скана.'});
    }
  } else if(['jpg','jpeg','png','webp'].includes(ext)) {
    if(!recognize)throw new Error('Для распознавания изображения требуется подключение к серверному OCR.');
    const ocr=await recognize(file); text=ocr.text;
    if(!text.trim())warnings.push({code:'OCR_EMPTY',message:'OCR завершился, но текст распознать не удалось. Проверь качество скана.'});
  } else throw new Error('Формат не поддерживается. Используй XLSX, CSV, DOCX, TXT, MD, PDF или изображение JPG/PNG/WEBP.');
  if(text.trim()&&!Object.keys(sections).length)sections=splitSections(text,role);
  if(Array.isArray((sections.accessPoints as {items?:unknown[]}|undefined)?.items)&&((sections.accessPoints as {items:unknown[]}).items.length!==6))warnings.push({code:'ACCESS_POINTS_COUNT',message:'Для серверного сохранения раздела «Точки доступа» требуется ровно 6 структурированных строк. Проверь раздел или импортируй JSON.'});
  if(text.trim()) {
    warnings.push(...detectPersonalData(text));
    document={id:'doc-'+Date.now(),title:name.replace(/\.[^.]+$/,''),fileName:name,path:'',category:'other',isPublic:false,showTextPreview:true,extractedText:text,uploadedAt:moscowNow()};
    sections.documents={items:[document]};
  }
  return {sections,document,warnings,sourceName:name,sha256};
}
