import {describeMessageTime, resolveCalendarDate, literalTime, questionFor} from './calendar-context.js';
import {ambiguousTimeChoices,hasAmbiguousTime} from './agenda-drafts.js';
import {weekRange,localDateKey} from './reminders.js';
import {findPeople} from './people.js';

export const models=[
  {id:'230M',name:'Ultraligero',mb:149},
  {id:'350M',name:'Ligero',mb:219},
  {id:'1.2B-Instruct',name:'Avanzado',mb:696}
];
export function recommend(status,scores={},installedOnly=true){
  const eligible=models.filter(m=>status?.models?.some(x=>x.id===m.id&&x.fits&&(!installedOnly||x.installed)));
  const measured=eligible.filter(m=>scores[m.id]?.ok && scores[m.id].ms>0);
  if(measured.length){
    const fastest=Math.min(...measured.map(m=>scores[m.id].ms));
    return measured.filter(m=>scores[m.id].ms<=Math.max(4000,fastest*1.35)).at(-1);
  }
  const target=status?.totalMiB>=5700?696:status?.totalMiB>=3300?219:149;
  const valid=eligible.filter(m=>scores[m.id]?.ok!==false);
  return valid.filter(m=>m.mb<=target).at(-1)||valid[0];
}
const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const literal=(text,part)=>{
  const clean=s=>' '+fold(s.replace(/[¿?¡!,;()]+/g,' ').replace(/\.+$/,''))+' ';
  return !!part?.trim()&&clean(part).trim().length>0&&clean(text).includes(clean(part));
};
const reply=text=>({kind:'reply',text});
const safe=s=>String(s??'').replace(/[<>]/g,'').replace(/[\r\n]+/g,' ');
const fieldNames=['accion','titulo','dia','hora','persona','respuesta'];
const actions=['crear','reagendar','consultar','buscar_nota','nota','persona','preguntar','conversar','no_actuar'];
export function buildPrompt(message,chat=[],draft){
  const time=describeMessageTime(message);
  const index=chat.indexOf(message);
  const history=index<0?[]:chat.slice(0,index).filter(m=>m.localOnly&&m.status!=='failed'&&m.status!=='pending')
    .slice(-4).map(m=>(m.role==='user'?'Usuario: ':'Luna: ')+safe(m.content).slice(0,125));
  const context=draft?.local?JSON.stringify({titulo:draft.args?.title,dia:draft.args?.date,hora:draft.args?.time,falta:draft.missingField}):'';
  const system=[
    'Eres Luna, asistente de agenda en español. Hoy: '+time.phrase+'.',
    'Devuelve JSON. accion: crear (recordatorio), reagendar, consultar (agenda), buscar_nota, nota, persona, preguntar, conversar o no_actuar.',
    'Copia del mensaje titulo, dia, hora y persona literales. No calcules fechas ni inventes datos. Campos ausentes: "". No confundas consultas con órdenes. No ejecutes nada. En respuesta solo contesta conversaciones o pide aclaración.',
    'Ejemplo: Mañana a las 7 junta con Ana => {"accion":"crear","titulo":"junta","dia":"Mañana","hora":"a las 7","persona":"Ana","respuesta":""}',
    ...history,context?'Borrador: '+safe(context).slice(0,230):''
  ].filter(Boolean).join('\n');
  return '<|startoftext|><|im_start|>system\n'+system+'<|im_end|>\n<|im_start|>user\n'+safe(message.content)+'<|im_end|>\n<|im_start|>assistant\n';
}
export function decode(text){
  const row=JSON.parse(text);
  if(!row||!actions.includes(row.accion)||Object.keys(row).length!==fieldNames.length||
    fieldNames.some(k=>typeof row[k]!=='string'||row[k].length>500||/[<>\x00-\x1f]/.test(row[k])))throw Error('Respuesta incompleta.');
  return Object.fromEntries(fieldNames.map(k=>[k,row[k].trim()]));
}

export function proposal(raw,{message,people=[],tasks=[],draft,base}){
  const r=decode(raw), text=message.content, v=fold(text);
  const ref=describeMessageTime(message).civil;
  const read=r.accion==='consultar';
  const day=literal(text,r.dia)?r.dia:'';
  const time=literal(text,r.hora)?literalTime(r.hora):null;
  const person=literal(text,r.persona)?r.persona:'';
  const date=day?resolveCalendarDate(day,ref,{read}):null;
  if(base&&base.kind!=='reply')return base;
  if(r.accion==='no_actuar')return reply('No hice cambios en tu agenda.');
  if(r.accion==='preguntar'||r.accion==='conversar'){
    if(!r.respuesta||/\b(agend|guard|program|registr|cambi|actualiz|elimin|anot|recordare|avisare|listo|tienes|agenda|pendiente)\w*/.test(fold(r.respuesta)))return base||null;
    return reply(r.respuesta);
  }
  if(r.accion==='persona'){
    if(!person)return reply('¿Qué nombre o relación quieres buscar?');
    const matches=findPeople(people,person,{allowEmpty:false});
    if(!matches.length)return reply('No encontré ese contacto.');
    if(matches.length!==1)return reply('¿A quién te refieres? '+matches.slice(0,5).map(p=>p.name).join(', '));
    const p=matches[0];
    const key=/correo|email/.test(v)?'email':/telefono|numero|celular/.test(v)?'phone':/cumple/.test(v)?'birthday':/trabaja|empresa/.test(v)?'company':'relationship';
    return reply(p.name+': '+(p[key]||'no tengo ese dato.'));
  }
  if(r.accion==='buscar_nota')return literal(text,r.titulo)?{kind:'notes',args:{query:r.titulo}}:reply('¿Qué palabra busco en tus notas?');
  if(read){
    if(r.persona&&!person)return reply('¿Qué persona quieres consultar?');
    if(r.hora&&!time)return reply('¿Qué hora quieres consultar?');
    const args={status:/pendiente/.test(v)?'pending':/terminad|completad/.test(v)?'completed':'all'};
    if(/\besta semana\b/.test(v)){
      const range=weekRange(localDateKey(ref));args.dateFrom=range.start;args.dateTo=range.end;
    }else if(date?.date&&!date.issue)args.dateFrom=args.dateTo=date.date;
    else if(day||r.dia||/\bhoy|manana|semana|lunes|martes|miercoles|jueves|viernes|sabado|domingo\b/.test(v))return reply('¿Para qué día consulto tu agenda?');
    if(literal(text,r.titulo))args.query=r.titulo;
    if(person){
      const matches=findPeople(people,person,{allowEmpty:false});
      if(matches.length!==1)return reply('¿De qué persona quieres consultar los pendientes?');
      args.personId=matches[0].id;
    }
    return {kind:'tasks',args,times:time?.times||(time?.time?[time.time]:undefined)};
  }
  // Generated text never confirms a draft or supplies a database ID.
  if(/[«»“”"]/.test(text)||/\b(no|nunca|tampoco|si|quiza|excepto|cada|despues de|luego|dijo|ejemplo|ayer fui)\b/.test(v)||
    /^(?:¿?)(que|cuando|donde|cuanto|tengo algo|ya|como|quien|cual)\b/.test(v))return reply('¿Puedes aclararme qué quieres hacer? No hice cambios.');
  if(r.accion==='nota')return literal(text,r.titulo)?{kind:'note-draft',content:r.titulo}:reply('¿Qué quieres anotar?');
  if(draft&&!draft.local)return null;
  const editing=r.accion==='reagendar';
  const action=editing?'actualizar_tarea':'crear_tarea';
  if(draft&&draft.action!==action)return null;
  const args={},plan={kind:'action',action,args,resume:!!draft};
  if(editing){
    const matches=literal(text,r.titulo)?tasks.filter(t=>fold(t.title)===fold(r.titulo)):[];
    if(matches.length===1&&!draft?.args?.id)args.id=matches[0].id;
  }else if(r.titulo&&r.titulo.length<=100&&literal(text,r.titulo))args.title=r.titulo;
  if(person)args.personName=person;
  if(r.persona&&!person)args.aclarar='personName';
  if(time?.time&&!hasAmbiguousTime(text))args.time=time.time;
  else if(r.hora||hasAmbiguousTime(text)||editing&&!draft?.args?.time){
    args.aclarar='time';plan.times=ambiguousTimeChoices(text);
    if(!plan.times.length)plan.times=time?.times||[];
  }
  if(date?.date&&!date.issue)args.date=date.date;
  else if(r.dia||editing&&!draft?.args?.date&&!args.time){
    args.aclarar='date';
    if(date?.issue){plan.dateOptions=date.options;plan.dateQuestion=questionFor(date,ref)}
  }
  if(!Object.keys(args).length)return null;
  return plan;
}
