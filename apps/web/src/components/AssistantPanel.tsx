import {useEffect,useRef,useState} from 'react';
import {Alert,Button,Card,Input,Select,Space,Tag,Typography,List,Tooltip} from 'antd';
import {AudioOutlined,ClearOutlined,SoundOutlined,StopOutlined} from '@ant-design/icons';
import {api} from '../lib/api';
const {Paragraph,Text}=Typography;
type P='auto'|'ollama'|'yandex'|'deepseek'|'gemini'|'anthropic'|'openai';
type S={providers:{ollama:boolean;yandex:boolean;deepseek:boolean;gemini:boolean;anthropic:boolean;openai:boolean};primaryProvider?:string;defaultProvider?:'auto';enabled:boolean};
type Turn={role:'user'|'assistant';content:string};
const HISTORY_KEY='spk-assistant-history-v1';
export default function AssistantPanel(){
 const[p,setP]=useState<P>('auto'),[q,setQ]=useState(''),[turns,setTurns]=useState<Turn[]>([]),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[s,setS]=useState<S|null>(null),[listening,setListening]=useState(false),[speaking,setSpeaking]=useState(false);
 const recognition=useRef<any>(null);
 const configured=Boolean(s&&Object.values(s.providers).some(Boolean));
 useEffect(()=>{api<S>('assistant/status').then(setS).catch(()=>setS(null));try{const saved=localStorage.getItem(HISTORY_KEY);if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed))setTurns(parsed.slice(-40));}}catch{}},[]);
 useEffect(()=>{try{localStorage.setItem(HISTORY_KEY,JSON.stringify(turns.slice(-40)));}catch{}},[turns]);
 async function ask(){const text=q.trim();if(!text||busy)return;const history=turns.slice(-8);setBusy(true);setErr('');setQ('');setTurns(v=>[...v,{role:'user',content:text}]);try{const r=await api<{provider:string;answer:string}>('assistant/chat',{method:'POST',body:JSON.stringify({provider:p,message:text,history})});setTurns(v=>[...v,{role:'assistant',content:r.answer}]);}catch(e){const m=e instanceof Error?e.message:'';setErr(m.includes('SENSITIVE_DATA_LOCAL_ONLY')?'Этот запрос содержит персональные или закрытые финансовые сведения. Он может обрабатываться только локальной Ollama. Включи её или обезличь данные.':m.includes('PERSONAL_DATA')?'Не отправляй телефоны, адреса, email, паспортные данные и другие персональные сведения.':m.includes('NOT_CONFIGURED')?'Ассистент не настроен: выбранный провайдер не подключён на сервере.':m.includes('RATE_LIMITED')?'Превышен лимит запросов. Попробуй позже.':'Не удалось получить ответ. Проверь настройки и подключение.');}finally{setBusy(false);}}
 function startVoice(){const w=window as any;const C=w.SpeechRecognition||w.webkitSpeechRecognition;if(!C){setErr('Голосовой ввод не поддерживается этим браузером. Можно использовать клавиатуру.');return;}const rec=new C();rec.lang='ru-RU';rec.interimResults=false;rec.maxAlternatives=1;rec.onresult=(e:any)=>setQ((v:string)=>v+(v?' ':'')+e.results[0][0].transcript);rec.onerror=()=>setErr('Не удалось распознать речь. Проверь разрешение микрофона.');rec.onend=()=>setListening(false);recognition.current=rec;setListening(true);rec.start();}
 function stopVoice(){recognition.current?.stop();setListening(false);}
 function speak(text:string){if(!('speechSynthesis'in window)){setErr('Озвучивание не поддерживается этим браузером.');return;}window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='ru-RU';u.onstart=()=>setSpeaking(true);u.onend=()=>setSpeaking(false);u.onerror=()=>setSpeaking(false);window.speechSynthesis.speak(u);}
 function clearHistory(){setTurns([]);window.speechSynthesis?.cancel();setSpeaking(false);}
 return <Card title="СПК-Ассистент" extra={<Tag color="gold">AI · русский язык</Tag>}>
  <Paragraph>Помощник по общим вопросам и навигации по порталу. Не вводи персональные данные, пароли, платёжные реквизиты или сведения из закрытых документов. История хранится только в этом браузере. Локальная Ollama может работать без отправки запросов внешним AI-провайдерам.</Paragraph>
  {s&&!configured&&<Alert type="info" showIcon message="Ассистент не настроен" description="На сервере не подключён ни один AI-провайдер. Остальные разделы сайта и личного кабинета работают независимо." style={{marginBottom:12}}/>}
  {!s&&<Alert type="info" showIcon message="Не удалось проверить настройки ассистента" description="Попробуй обновить раздел позже. Это не влияет на работу остальных разделов." style={{marginBottom:12}}/>}
  <Space wrap style={{marginBottom:12}}>
   <Select value={p} onChange={setP} disabled={!configured} style={{width:210}} options={[{value:'auto',label:'Автовыбор (Ollama → Yandex → DeepSeek → Gemini → Claude → GPT)'},{value:'ollama',label:'Ollama — локальная',disabled:!s?.providers.ollama},{value:'yandex',label:'Yandex AI Studio',disabled:!s?.providers.yandex},{value:'deepseek',label:'DeepSeek',disabled:!s?.providers.deepseek},{value:'gemini',label:'Google Gemini',disabled:!s?.providers.gemini},{value:'anthropic',label:'Anthropic Claude',disabled:!s?.providers.anthropic},{value:'openai',label:'OpenAI GPT',disabled:!s?.providers.openai}]}/>
   <Text type="secondary">Ollama: {s?.providers.ollama?'готова':'не настроена'} · Yandex: {s?.providers.yandex?'готов':'—'} · DeepSeek: {s?.providers.deepseek?'готов':'—'} · Gemini: {s?.providers.gemini?'готов':'—'} · Claude: {s?.providers.anthropic?'готов':'—'} · GPT: {s?.providers.openai?'готов':'—'}</Text>
  </Space>
  <List dataSource={turns} locale={{emptyText:'Начни диалог с вопроса'}} renderItem={(t,i)=><List.Item key={i}><div style={{width:'100%'}}><Text strong>{t.role==='user'?'Ты':'СПК-Ассистент'}</Text><Paragraph style={{whiteSpace:'pre-wrap',marginBottom:4}}>{t.content}</Paragraph>{t.role==='assistant'&&<Button size="small" icon={<SoundOutlined/>} onClick={()=>speak(t.content)}>Озвучить</Button>}</div></List.Item>}/>
  <Input.TextArea value={q} disabled={!configured} onChange={e=>setQ(e.target.value)} rows={3} maxLength={4000} placeholder="Задай вопрос..." onPressEnter={e=>{if(!e.shiftKey){e.preventDefault();void ask();}}}/>
  <Space wrap style={{marginTop:12}}>
   <Button type="primary" onClick={()=>void ask()} loading={busy} disabled={!configured||!q.trim()}>Отправить</Button>
   <Button disabled={!configured} icon={listening?<StopOutlined/>:<AudioOutlined/>} onClick={listening?stopVoice:startVoice}>{listening?'Остановить запись':'Голосовой ввод'}</Button>
   <Button disabled={!configured} icon={speaking?<StopOutlined/>:<SoundOutlined/>} onClick={()=>{if(speaking){window.speechSynthesis.cancel();setSpeaking(false);}else{const last=[...turns].reverse().find(x=>x.role==='assistant');if(last)speak(last.content);}}}>{speaking?'Остановить озвучивание':'Прочитать ответ'}</Button>
   <Tooltip title="Очистить историю на этом устройстве"><Button icon={<ClearOutlined/>} onClick={clearHistory}>Очистить историю</Button></Tooltip>
  </Space>
  {err&&<Alert type="warning" message={err} style={{marginTop:12}}/>}
 </Card>;
}
