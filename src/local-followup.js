import { resolveCalendarDate } from './calendar-context.js';
import { isCalendarDate, localDateKey } from './reminders.js';
import { draftReplyText, replyDay, taskWhenReply } from './assistant-replies.js';

const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const normalize=s=>fold(s).replace(/[^a-z0-9 ]+/g,' ').trim().replace(/\s+/g,' ');
const phraseDays='(?:pasado manana|manana|hoy|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|el proximo (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))';
const split=new RegExp(`^(${phraseDays}) (.{2,100}?)\\s+y\\s+(${phraseDays}) (.{2,100})$`);
const ignored=new Set(['el','la','los','las','de','del','al','por','para','a','lo','mi','me','un','una','primero','primera','la','tarea','aviso','recordatorio','agendar','agenda','agendame','pon','quiero','prepara']);
const verbTokens={pagar:'pago',pagare:'pago',pague:'pago',llevar:'llevo',llevare:'llevo',comprar:'compro',compra:'compro',entregar:'entrego',entrega:'entrego',llamar:'llamo',llamada:'llamo',pasar:'paso'};
const tokens=s=>[...new Set(normalize(s).split(' ').filter(w=>w.length>1&&!ignored.has(w)).map(w=>verbTokens[w]??w))];
const brief=s=>s.trim().replace(/^(pago|llevo|compro|entrego|llamo|paso|envio|recojo|reviso|firmo|visito|estudio|voy)\b/i,verb=>({pago:'Pagar',llevo:'Llevar',compro:'Comprar',entrego:'Entregar',llamo:'Llamar',paso:'Pasar',envio:'Enviar',recojo:'Recoger',reviso:'Revisar',firmo:'Firmar',visito:'Visitar',estudio:'Estudiar',voy:'Ir'})[fold(verb)]).replace(/^./u,s=>s.toUpperCase());

export function latestChoiceContext(chat,messageId){
  const index=chat.findIndex(m=>m.id===messageId);
  let turns=0;
  for(let i=index-1;i>=0;i--){
    const item=chat[i];
    if(item.role!=='user')continue;
    if(++turns>12)return null;
    if(Object.hasOwn(item,'referenceFocus')&&!Object.hasOwn(item,'localChoices'))return null;
    if(!Object.hasOwn(item,'localChoices'))continue;
    if(!Array.isArray(item.localChoices))return null;
    const choices=item.localChoices.filter(c=>typeof c?.title==='string'&&c.title.length<=120&&isCalendarDate(c.date)).slice(0,2);
    return choices.length?choices:null;
  }
  return null;
}

export function planTaskChoices(raw,value,{draft,reference,choices}){
  if(/[\n;“”"«»]/.test(value))return null;
  const match=value.match(split);
  if(match&&!draft&&!/\b(?:si|no|cada|a las?|por la|en la|antes|despues|para cuando|luego|tambien|excepto|urgente|prioridad|y el|y la)\b/.test(match[2]+' '+match[4])){
    if(![match[2],match[4]].every(part=>/^(?:pago|pagare|llevo|llevare|compro|compre|entrego|entregare|llamo|llamare|paso|pasare|envio|recojo|reviso|firmo|visito|estudio|voy|tengo que|debo)\s/.test(part)))return null;
    const dateA=resolveCalendarDate(match[1],reference), dateB=resolveCalendarDate(match[3],reference);
    if(dateA?.date&&!dateA.issue&&dateB?.date&&!dateB.issue){
      const fromA=match[1].length+1, fromB=value.length-match[4].length;
      const list=[{title:brief(raw.slice(fromA,fromA+match[2].length)),date:dateA.date},{title:brief(raw.slice(fromB)),date:dateB.date}];
      const lines=list.map((choice,index)=>`${index+1}. ${choice.title} — ${replyDay(choice.date,reference)}`);
      return {kind:'choice',topic:'varias',choices:list,text:`Me mencionaste dos cosas. ¿Cuál preparo primero?\n\n${lines.join('\n')}`};
    }
  }
  if(!choices?.length||draft)return null;
  if(/^(?:olvida|cancela|descarta) (?:ambas|las opciones|las dos|las otras tareas)$/.test(value))return {kind:'choice',choices:[],text:'Descarté las opciones pendientes. No cambié tu agenda.'};
  if(!/^[\p{L}\p{N} .'-]{1,75}$/u.test(raw)||/\b(?:no|si|pero|luego|debo|que tengo|que hay|de que|ya pague|hoy|manana|ayer)\b/.test(value))return null;
  const index= /^(?:opcion )?(?:1|primera|la primera|el primero|primero)$/.test(value)?0:
    /^(?:opcion )?(?:2|segunda|la segunda|el segundo|segundo)$/.test(value)?1:
    choices.length===1&&/^(?:la otra|el otro|la restante|la que falta)$/.test(value)?0:undefined;
  const words=tokens(value);
  const scores=choices.map(candidate=>{const set=new Set(tokens(candidate.title));return words.filter(word=>set.has(word)).length;});
  const best=Math.max(0,...scores);
  const matching=scores.flatMap((score,i)=>score===best&&score===words.length&&score>0?[i]:[]);
  const selected=index!==undefined?choices[index]:matching.length===1?choices[matching[0]]:undefined;
  if(!selected){
    if(index!==undefined||matching.length>1||/^(?:ambas|las dos|cualquiera)$/.test(value))return {kind:'reply',topic:'varias',text:'Elige una opción por su nombre o número; no preparé ninguna.'};
    return null;
  }
  const plan={kind:'action',topic:'varias',action:'crear_tarea',args:{...selected},remainingChoices:choices.filter(c=>c!==selected)};
  if(selected.date<localDateKey(reference)){
    plan.args={title:selected.title,aclarar:'date'};
    plan.dateQuestion=`La fecha original de «${selected.title}» (${selected.date}) ya pasó. ¿Qué fecha futura quieres usar?`;
  }
  return plan;
}

// A focus stores IDs, not a copy of the agenda or the note body. Preserve the order
// that was shown to the user, even if a saved item is later renamed or deleted.
const focusLimit=8;
export function makeReferenceFocus(kind,items){
  return {kind,ids:[...new Set(items.map(item=>item.id).filter(id=>typeof id==='string'&&id))].slice(0,kind==='notes'?3:focusLimit)};
}

export function latestReferenceFocus(chat,messageId){
  const index=chat.findIndex(m=>m.id===messageId);
  let turns=0;
  for(let i=index-1;i>=0;i--){
    const item=chat[i];
    if(item.role!=='user')continue;
    if(++turns>focusLimit)return null;
    if(item.status==='pending'||item.status==='failed'||item.status==='sending')continue;
    if(item.taskReceipt?.id)return item.taskReceipt.undone?null:makeReferenceFocus('tasks',[item.taskReceipt]);
    if(Object.hasOwn(item,'referenceFocus'))return item.referenceFocus;
    if(Array.isArray(item.noteResults))return makeReferenceFocus('notes',item.noteResults);
    if(item.localChoices?.length)return null;
  }
  return null;
}

const taskRef='(?:eso|esa tarea|ese recordatorio|lo anterior|la anterior|el anterior|la primera|la segunda|la tercera|el primero|el segundo|el tercero)';
const move=new RegExp(`^(?:(?:mueve|mover|cambia|cambiar|reagenda|reagendar|reprograma|reprogramar|pasa|pasar|pospon|posponer|aplaza|aplazar)(?:lo|la)\\b|(?:mueve|mover|cambia|cambiar|reagenda|reagendar|reprograma|reprogramar|pasa|pasar|pospon|posponer|aplaza|aplazar) (${taskRef})\\b)(?: (.+))?$`);
const selectedOrdinal=/^(?:(?:la |el |opcion |la opcion )?(primera|primero|segunda|segundo|tercera|tercero|cuarta|cuarto|quinta|quinto|sexta|sexto|septima|septimo|octava|octavo|[1-8]))$/;
const ordinals=['primer','segund','tercer','cuart','quint','sext','septim','octav'];
const ordinalIndex=s=>{
  const match=selectedOrdinal.exec(s);
  if(!match)return null;
  const number=Number(match[1]);
  return number?number-1:ordinals.indexOf(match[1].slice(0,-1));
};
const unsafeReference=/[\n;“”"«»]|\b(?:no|si|pero|o|y luego|tambien|excepto|cada)\b/;
const validTime=value=>typeof value==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
function cleanSchedule(schedule){
  const {date,time,aclarar}=schedule?.args??{};
  return {args:{...(isCalendarDate(date)?{date}:{}),...(validTime(time)?{time}:{}),...(['date','time'].includes(aclarar)?{aclarar}:{})},
    times:Array.isArray(schedule?.times)?schedule.times.filter(validTime).slice(0,2):undefined,
    dateOptions:Array.isArray(schedule?.dateOptions)?schedule.dateOptions.filter(isCalendarDate).slice(0,2):undefined,
    dateQuestion:typeof schedule?.dateQuestion==='string'?schedule.dateQuestion.slice(0,250):undefined,
    timeQuestion:typeof schedule?.timeQuestion==='string'?schedule.timeQuestion.slice(0,250):undefined};
}

export function planContextFollowup(raw,value,{draft,focus,tasks,notes,people,reference,parseSchedule,question,politeRequest}){
  const reply=text=>({kind:'reply',topic:'referencia',text});
  if(/^(?:retoma(?:mos)? (?:el borrador|lo pendiente)|(?:continua|continuemos|sigamos) con (?:eso|el borrador|lo pendiente)|en que (?:quedamos|nos quedamos))$/.test(value)){
    return {...reply(draft?.question ? draftReplyText(draft,{tasks,people,reference,recap:true}) : 'No tenemos ningún recordatorio a medias. ¿Qué tarea o nota quieres retomar?'),recap:!!draft};
  }
  if(draft){
    if(!draft.local||!['crear_tarea','actualizar_tarea'].includes(draft.action)||!['date','time','confirm'].includes(draft.missingField))return null;
    const correction=value.match(/^(?:mejor|ponlo|dejalo|cambialo),? (?:para )?(.+)$/);
    if(!correction||question||unsafeReference.test(correction[1]))return null;
    const schedule=parseSchedule(raw.slice(-correction[1].length),reference);
    return schedule?{kind:'action',topic:'referencia',action:draft.action,resume:true,...schedule}:null;
  }
  const type=focus?.kind;
  const isNote=type==='notes'||type==='choose-note';
  const choosing=type==='choose-note'||type==='choose-task';
  const declined=/^no (?:la|lo) (?:muevas|cambies|reagendes|reprogrames|pases|pospongas|aplaces)(?: para .+)?$/.test(value);
  if(!question&&(declined||(choosing&&/^(?:olvidalo|cancelalo|descarta (?:las opciones|el cambio))$/.test(value)))){
    return {...reply('De acuerdo. No cambié tu agenda ni tus notas.'),referenceFocus:null};
  }
  if(unsafeReference.test(raw))return null;
  const noteRead=value.match(/^(?:y )?(?:(?:lee(?:me)?|muestrame|abre) (esa|esa nota|el apunte|la primera|la segunda|la tercera)|(?:que dice|que decia|que contiene|de que trata)(?: (esa nota|la nota|el apunte|la primera|la segunda|la tercera))?)$/);
  const taskRead=value.match(/^(?:y )?(?:(?:a que hora|cuando|para cuando) (?:es|era|quedo|esta)(?: (esa|esa tarea|ese recordatorio|la primera|la segunda|la tercera|el primero|el segundo|el tercero))?|a que hora|cuando es)$/);
  const contactRead=/^(?:y )?(?:con quien (?:es|era|quedo|esta)|quien (?:tenia|tiene|lleva) esa tarea|quien (?:esta|estaba) asignad[oa])$/.test(value);
  const reschedule=value.match(move);
  const selecting=choosing&&!question&&/^[\p{L}\p{N} .'-]{1,120}$/u.test(raw);
  if(!noteRead&&!taskRead&&!contactRead&&!reschedule&&!selecting)return null;
  const ids=Array.isArray(focus?.ids)?focus.ids.slice(0,focusLimit):[];
  const items=isNote?notes:tasks;
  const missing=isNote?'Esa nota ya no está disponible. ¿Cuál quieres buscar?':'Esa tarea ya no está disponible. ¿Cuál quieres usar?';
  const labels=isNote?'nota':'tarea';
  const get=id=>typeof id==='string'&&items.find(item=>item.id===id);
  const live=ids.map((id,index)=>({item:get(id),index})).filter(row=>row.item);
  const choose=()=>`¿A qué ${labels} te refieres?\n\n${live.map(({item,index})=>`${index+1}. ${item.title}${item.date?' — '+replyDay(item.date,reference):''}${item.time?' a las '+item.time:''}`).join('\n')}`;
  const withItem=(item,followup,schedule)=>{
    const referenceFocus=makeReferenceFocus(isNote?'notes':'tasks',[item]);
    if(followup==='show')return {kind:'note-reference',topic:'referencia',id:item.id,referenceFocus};
    if(followup==='when')return {...reply(taskWhenReply(item,reference)),referenceFocus};
    if(followup==='person'){
      const contact=item.personId&&people.find(person=>person.id===item.personId);
      return {...reply(contact?`Agendaste «${item.title}» con ${contact.name}.`:`No veo a nadie asignado a «${item.title}».`),referenceFocus};
    }
    if(followup==='move' && schedule && Object.keys(schedule.args).length){
      return {kind:'action',topic:'referencia',action:'actualizar_tarea',...schedule,args:{...schedule.args,id:item.id},referenceFocus};
    }
    return reply('¿Para cuándo quieres mover «'+item.title+'»?');
  };

  if(selecting && !noteRead && !taskRead && !contactRead && !reschedule){
    const ordinal=ordinalIndex(value);
    const exact=ordinal===null?live.filter(({item})=>normalize(item.title)===normalize(raw)):[];
    if(exact.length>1)return reply(choose());
    if(ordinal!==null||exact.length){
      const item=ordinal!==null?get(ids[ordinal]):exact[0].item;
      if(!item)return reply(missing);
      if(isNote)return withItem(item,'show');
      if(focus.followup==='move')return withItem(item,'move',cleanSchedule(focus.schedule));
      return withItem(item,focus.followup==='person'?'person':'when');
    }
  }

  if(!noteRead&&!taskRead&&!contactRead&&!reschedule)return null;
  if(reschedule&&question&&!politeRequest)return reply('Si quieres cambiar una tarea, dime cuál y para cuándo. No hice cambios.');
  if(noteRead&&!isNote)return reply('¿A qué nota te refieres? Dime su título o algún tema para buscarla.');
  const schedule=reschedule&&(reschedule[2]?parseSchedule(raw.slice(-reschedule[2].length),reference):{args:{aclarar:'date'}});
  if(type!=='tasks'&&type!=='choose-task'&&(taskRead||contactRead||reschedule)){
    if(schedule)return {kind:'action',topic:'referencia',action:'actualizar_tarea',...schedule,referenceFocus:null};
    return reply('¿A qué tarea te refieres? Dime su nombre o consulta primero tu agenda.');
  }
  const label=noteRead?(noteRead[1]??noteRead[2]):taskRead?taskRead[1]:reschedule?.[1];
  const ordinal=label===undefined?null:ordinalIndex(label);
  if(!ids.length)return reschedule&&schedule?{kind:'action',topic:'referencia',action:'actualizar_tarea',...schedule,referenceFocus:null}:
    reply(`No encontré una ${labels} en la última consulta. ¿Cuál quieres buscar?`);
  if(!live.length)return reply(missing);
  const followup=noteRead?'show':taskRead?'when':contactRead?'person':'move';
  if(reschedule&&!schedule)return reply('No entendí el horario nuevo. Dime para cuándo quieres mover la tarea.');
  if(ordinal===null&&ids.length!==1){
    return {kind:'focus',topic:'referencia',text:choose(),referenceFocus:{kind:isNote?'choose-note':'choose-task',ids,followup,...(schedule?{schedule}: {})}};
  }
  const item=get(ids[ordinal??0]);
  if(!item)return reply(missing);
  return withItem(item,followup,schedule);
}
