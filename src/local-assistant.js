import { classify, unpack } from './luna-intents-runtime.js';
import { isCalendarDate, localDateKey, weekRange } from './reminders.js';
import { normalizeLocalChat, planClarification } from './local-clarifications.js';
import { planCalendarTurn } from './calendar-context.js';
import { planContextFollowup, planTaskChoices } from './local-followup.js';
import { ambiguousTimeChoices } from './agenda-drafts.js';
import { findPeople } from './people.js';

const modelUrl = new URL('./luna-intents.bin', import.meta.url);
let cachedModel;
export function loadLocalModel() {
  cachedModel ??= fetch(modelUrl).then(async response => {
    if (!response.ok) throw new Error('No se encontró el modelo local.');
    return unpack(new Uint8Array(await response.arrayBuffer()));
  }).catch(error => { cachedModel = undefined; throw error; });
  return cachedModel;
}

// Keep string offsets (and accents) when taking titles, searches and contact names from the message.
const fold = value => value.replace(/\p{L}/gu, letter=>letter.normalize('NFD').replace(/\p{M}/gu,'')).toLowerCase();
const strip = value => value.normalize('NFC').trim().replace(/^[¡¿]+|[.!?¡¿]+$/g,'').trim();
const prefix = /^(?:(?:oye|por fa(?:vor)?|porfa|luna|podrias|puedes|quiero que|necesito que|me)[, ]+)+/;
const create = /^(?:re cuerda me|recuerdame|recuerda|recuerdes|acuerdame|avisame|anotame|anota|agendame|agenda|apuntame|apunta|programame|programa|ponme|pon|agregame|agrega|anademe|anade|crea|calendariza|haz)\b\s*(?:(?:un recordatorio|una tarea)(?:\s*(?:de |para |: *)|\s*$))?/;
const reschedule = /^(?:re agenda|reagenda(?:lo|me)?|reprograma(?:lo|me)?|mueve(?:lo|me)?|cambia(?:lo|me)?|pasa(?:lo|me)?|pospon(?:lo|me)?|aplaza(?:lo)?|recorre|atrasa)\b\s*/;
const days = ['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
const daySource = `\\d{4}-\\d{2}-\\d{2}|pasado manana|hoy|manana|(?:el |este |al )(?:${days.join('|')})`;
const dayEnd = new RegExp(`(?:^|\\s)(?:para )?(${daySource})$`);
const numberWords = ['cero','una','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'];
const clockSource = `\\d{1,3}(?::\\d{2})?|${numberWords.join('|')}|uno`;
const clockEnd = new RegExp(`(?:^|\\s)(?:a las? )?(${clockSource})(?:\\s*(a\\.?\\s*m\\.?|p\\.?\\s*m\\.?|(?:de|en|por) la (?:manana|tarde|noche|madrugada)))?$`);
const relativeEnd = /(?:^|\s)(?:dentro de|en) (\d{1,3}|un|una|dos|tres|cuatro|cinco|diez|quince|treinta) (minutos?|horas?)$/;
const broadEnd = /(?:^|\s)(?:por|en) la (?:manana|tarde|noche|madrugada)$/;
const unsafeWrite = /\b(?:no|nunca|tampoco|ni|si|quiza|tal vez|a lo mejor|o|excepto|pero|cada|repite|todos los|todas las|urgente|prioridad|aviso|notas?|etiquetas?|termina|completa|elimina|borra|tambien|luego|despues)\b|[;\n“”"«»]/;
const unsafeRead = /\b(?:no me muestres|no me digas|no busques|no consultes|no leas|salvo|excepto|o bien|pero|si llueve|y tambien)\b|[;\n“”"«»]/;

function dateFrom(text, reference) {
  if (isCalendarDate(text)) return text;
  const day = new Date(+reference);
  let offset = ({hoy:0,manana:1,'pasado manana':2})[text];
  if (offset === undefined) {
    const weekday = days.indexOf(text.split(' ').at(-1));
    if (weekday < 0) return undefined;
    // A bare weekday that is also today could mean today or next week.
    offset = (weekday-day.getDay()+7)%7;
    if (!offset) return undefined;
  }
  day.setDate(day.getDate()+offset);
  return localDateKey(day);
}

function clockFrom(match) {
  const [raw,period] = match.slice(1);
  const [h,m='00']=raw.split(':');
  let hour = /^\d+$/.test(h) ? Number(h) : h==='uno' ? 1 : numberWords.indexOf(h);
  if (hour<0 || hour>23 || Number(m)>59) return undefined;
  if (period) {
    if (hour<1 || hour>12) return undefined;
    hour=hour%12+(/p\.?\s*m|tarde|noche/.test(period)?12:0);
  } else if (hour>0 && hour<=12 && (!raw.includes(':') || /a las? /.test(match[0]))) return undefined;
  return String(hour).padStart(2,'0')+':'+m;
}

function scheduleFrom(raw,reference,{timeOnly=false}={}) {
  let rest=raw, args={}, ambiguousTime=false;
  let value=fold(rest);
  const relative=value.match(relativeEnd);
  if(relative){
    const n=Number(relative[1]) || ({un:1,una:1,quince:15,treinta:30})[relative[1]] || numberWords.indexOf(relative[1]);
    if(n>0){
      const at=new Date(+reference+n*(relative[2].startsWith('hora')?60:1)*60000);
      args={date:localDateKey(at),time:`${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')}`};
      rest=rest.slice(0,relative.index).trim();
    }else return null;
  } else {
    const clock=value.match(clockEnd), broad=value.match(broadEnd);
    if(clock && (timeOnly || /a las? |:|[ap]\.?\s*m|de la |en la |por la /.test(clock[0]))){
      const time=clockFrom(clock);
      if(time)args.time=time;
      else ambiguousTime=true;
      rest=rest.slice(0,clock.index).trim();
    } else if(broad){
      ambiguousTime=true;
      rest=rest.slice(0,broad.index).trim();
    }
    value=fold(rest);
    const day=value.match(dayEnd);
    if(day){
      args.date=dateFrom(day[1],reference);
      if(!args.date)return null;
      rest=rest.slice(0,day.index).trim();
    }
  }
  // Don't silently make unsupported times or partial dates part of a title or contact.
  if(/\b(?:hoy|manana|ayer|pasado|el proximo|lunes|martes|miercoles|jueves|viernes|sabado|domingo|a las?|a eso de|mediodia|medianoche|a medio dia|al rato|en un rato|en breve|\d{1,2}\s+(?:de|del)\s+[a-z]+|\d{1,2}\/\d{1,2}|para cuando|esta semana|este mes|mes que viene|ultimo dia|quincena)\b|\d:\d/.test(fold(rest)))return null;
  if(ambiguousTime && args.date)args.aclarar='time';
  return {rest,args,ambiguousTime};
}

function lookupTask(tasks, label) {
  const key=fold(strip(label)).replace(/^(?:el recordatorio|la tarea|la cita|lo) de\s+/,'');
  if(!key || /^(?:eso|esto|lo|la|la cita|la tarea|el recordatorio)$/.test(key))return undefined;
  const matches=tasks.filter(task=>fold(task.title.trim())===key || fold(task.title.trim())===fold(strip(label)));
  return matches.length===1 ? matches[0].id : undefined;
}

function referenceSchedule(input,reference){
  const text=input.replace(/^para\s+/i,'').replace(/^a\s+(?!las?\b|mediod[ií]a\b|medianoche\b)/i,'');
  const value=fold(text);
  const calendar=planCalendarTurn(text,value,{draft:{action:'actualizar_tarea',missingField:'date',args:{}},reference});
  if(calendar?.kind==='action')return {args:calendar.args,times:calendar.times,dateOptions:calendar.dateOptions,dateQuestion:calendar.dateQuestion,timeQuestion:calendar.timeQuestion};
  const parsed=scheduleFrom(text,reference,{timeOnly:/^a las?\b|:|\b(?:am|pm)$/.test(value)});
  if(!parsed||parsed.rest||(!parsed.args.date&&!parsed.args.time&&!parsed.ambiguousTime))return null;
  if(parsed.ambiguousTime){
    const times=ambiguousTimeChoices(text);
    return {args:{...parsed.args,aclarar:'time'},times};
  }
  return {args:parsed.args};
}

export function localDraftControl(text,draft) {
  const value=fold(strip(text));
  if(!draft)return false;
  if (/^(?:cancela|cancelemos|descarta) (?:el )?borrador$/.test(value))return true;
  if(draft.missingField==='conflict' && /^(?:manten(?: el)? horario|mantener(?: el)? horario|si,? manten(?: el)? horario)$/.test(value))return true;
  if(draft.candidateIds?.length && /^(?:(?:la\s+)?opcion\s+|la\s+)?[1-5]$/.test(value))return true;
  if(draft.local && draft.missingField==='confirm' && /^(?:guardar|guarda(?: la tarea| el cambio)?|confirma(?:r)?)$/.test(value))return true;
  return draft.action.endsWith('_tarea') && draft.missingField==='personName' && /^(?:sin asignar|sin persona|sin responsable)$/.test(value);
}

export function planLocalTurn(net,text,{draft,tasks=[],notes=[],people=[],reference=new Date(),choices,focus}={}) {
  if(typeof text!=='string' || text.length>500)return null;
  const normalized=normalizeLocalChat(text);
  let raw=strip(normalized), value=fold(raw);
  const opening=value.match(prefix);
  if(opening){raw=raw.slice(opening[0].length);value=fold(raw);}
  const list=planTaskChoices(raw,value,{draft,reference,choices});
  if(list)return list;
  const contextual=planContextFollowup(raw,value,{draft,focus,tasks,notes,people,reference,parseSchedule:referenceSchedule,question:/[?¿]/.test(text),politeRequest:/\b(?:puedes|podrias)\b/.test(opening?.[0]??'')});
  if(contextual)return contextual;
  const calendar=planCalendarTurn(raw,value,{draft,reference});
  if(calendar)return calendar;
  const clarification=planClarification(raw,value,{draft,reference,tasks});
  if(clarification)return clarification;
  if(draft?.local && draft.missingField==='personMeaning' && draft.personMeaning==='mother'){
    const resume=args=>({kind:'action',topic:'persona',action:draft.action,args,resume:true});
    if(/^(?:si(?:,? (?:mi mama|es mi mama|correcto))?|correcto|exacto|mi mama)$/.test(value))return resume({confirmPersonMeaning:true});
    if(/^(?:no(?:,? (?:me refiero a )?otra persona)?|otra persona)$/.test(value))return resume({aclarar:'personName'});
    if(/^(?:sin asignar|sin persona|sin responsable)$/.test(value))return resume({personName:''});
    const corrected=raw.match(/^(?:no,?\s+)?(?:con|(?:me )?refiero a|es)\s+([\p{L} .'-]{1,60})$/iu);
    if(corrected&&!/\b(?:y|no|si|para|pero|manana|luego)\b/.test(fold(corrected[1])))return resume({personName:corrected[1].trim()});
  }
  const guess=classify(net,normalized);
  const readValue=value.replace(/^recuerdas que /,'me recuerdas que ');

  if(!unsafeRead.test(value) && /^(?:(?:mis )?(?:tareas|recordatorios|pendientes)|(?:dame|muestra(?:me)?|lista|ensena(?:me)?)(?: las| los| mis)? (?:tareas|recordatorios|pendientes)|(?:(?:me recuerdas |recuerdame )?que (?:tareas|recordatorios|pendientes) tengo|(?:me recuerdas |recuerdame )?que tengo(?: pendiente)?))(?: (?:pendientes|completad[ao]s|terminad[ao]s))?(?: (?:para |de )?(?:hoy|manana|pasado manana|esta semana|de la semana))?$/.test(readValue)
      && ['consultar','aclarar'].includes(guess.intent)) {
    const status=/\b(?:completad[ao]s|terminad[ao]s)\b/.test(value)?'completed':/\bpendientes?\b/.test(value)?'pending':'all';
    const day=value.match(/(?:pasado manana|hoy|manana)$/)?.[0];
    const date=day && dateFrom(day,reference);
    const week=/semana$/.test(value) && weekRange(localDateKey(reference));
    const range=week ? {dateFrom:week.start,dateTo:week.end} : date ? {dateFrom:date,dateTo:date} : {};
    return {kind:'tasks',args:{...range,status}};
  }
  if(!unsafeRead.test(value) && guess.intent==='buscar_nota'){
    const match=value.match(/^(?:(?:busca(?:me)?|encuentra|localiza|muestra(?:me)?|abre|ensena(?:me)?|consulta|lee(?:me)?|revisa|dame|halla|trae) (?:(?:la|una|las|los|el|mis|mis ultimas) )?(?:notas?|apuntes?|anotaciones|no ta)(?: (?:de|del|sobre|acerca de|que dice|que habla de|que menciona|donde guarde) )?|(?:que (?:anote|escribi)|(?:busca|rastrea) (?:solo )?en mis (?:notas|apuntes))(?: sobre)?\s+)(.*)$/);
    if(match){
      const query=raw.slice(match[0].length-match[1].length).trim();
      if(!/\b(?:y dime|y busca|y cambia|y borra|y agrega|y crea|y anota|que tengan|en el mes|que guarde ayer)\b/.test(fold(query))){
        return {kind:'notes',args:{query:/^(?:recientes|ultimas)$/.test(fold(query))?'':query}};
      }
    }
  }
  if(/^(?:hola(?: luna)?|buenas(?: tardes| noches)?|buen dia(?: luna)?|(?:va )?gracias(?: luna)?|muchas gracias)$/.test(value)){
    return {kind:'reply',text:/gracias/.test(value)?'De nada.':'Hola. Puedes pedirme que te muestre tus tareas, busque una nota o prepare un recordatorio.'};
  }
  if(unsafeWrite.test(value))return null;
  if(draft){
    // These replies only fill a field; the usual draft validator still handles contact ambiguity and date ranges.
    const field=draft.missingField || draft.unresolved;
    let args;
    if(draft.local && draft.action==='crear_tarea' && ['title','time','date'].includes(field)){
      const parsed=scheduleFrom(raw,reference,{timeOnly:field==='time'||!draft.args.time});
      if(parsed && !parsed.rest){
        if(parsed.args.date || parsed.args.time){
          const date=parsed.args.date??draft.args.date;
          if(parsed.args.time && date && new Date(date+'T'+parsed.args.time+':00')<=reference){
            return {kind:'action',action:draft.action,resume:true,args:{...(parsed.args.date?{date}:{}),aclarar:'time'},timeQuestion:`Las ${parsed.args.time} de ese día ya pasaron. ¿Qué fecha u hora futura quieres usar?`};
          }
          return {kind:'action',action:draft.action,args:parsed.args,resume:true};
        }
        if(parsed.ambiguousTime && !draft.args.time)return {kind:'action',action:draft.action,args:{aclarar:'time'},resume:true};
      }
      const named=raw.match(/^(?:titulo\s*:\s*|se llama\s+|la tarea de\s+|me refiero a\s+)(.+)$/iu);
      const title=named?.[1] ?? raw;
      // A partial answer can arrive in either order. Do not mistake a date, a question or a new instruction for the title.
      if(!draft.args.title && title.length<=100 && !/[?¿]/.test(text) && !/^(?:que|cuando|donde|como|cual|quien|gracias|por favor)\b/.test(fold(title)) && !/\b(?:y luego|haz otra|agendame|agenda|recuerdame|avisame|programa|cancela|guardar|guarda|acepto|confirmo|confirma|ok|vale|bien|correcto|a eso de|hoy|ayer|manana|(?:el|este|proximo) (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:el |dia )\d{1,2} de|\d\s*(?:am|pm))\b/.test(fold(title))
        && /^[\p{L}][\p{L}\p{N} /.'’():+-]*$/u.test(title) && (named||/^[\p{L}]+(?:[ '.-]+[\p{L}\p{N}]+){0,10}$/u.test(title))){
        const details=scheduleFrom(title,reference);
        if(details?.rest)return {kind:'action',action:draft.action,args:{...details.args,title:details.rest},resume:true};
      }
    }
    if(field==='date' || field==='time'){
      if(field==='time' && /^\s*(?:de |por |en )?la (?:manana|tarde|noche|madrugada)$/.test(value) && draft.suggestedTimes?.length===2){
        const pm=/tarde|noche/.test(value);
        const time=draft.suggestedTimes.find(t=>(Number(t.slice(0,2))>=12)===pm);
        if(time)return {kind:'action',action:draft.action,args:{time},resume:true};
      }
      const parsed=scheduleFrom(raw,reference,{timeOnly:field==='time'});
      if(parsed && !parsed.rest && (parsed.args[field] || (field==='time' && parsed.args.aclarar==='time')))args=parsed.args;
      else if(parsed && !parsed.rest && field==='time' && parsed.ambiguousTime)args={aclarar:'time'};
    } else if(field==='task'){
      const id=lookupTask(tasks,raw);
      if(id)args={id};
    } else if(field==='personName' && raw.length<=70 && /^(?:(?:es|con|asigna a) )?[\p{L} .'’-]+$/u.test(raw)) {
      const personName=raw.replace(/^(?:es|con|asigna a)\s+/i,'');
      if(findPeople(people,personName,{allowEmpty:false}).length || !['crear','reagendar','consultar','buscar_nota'].includes(guess.intent))args={personName};
    } else if(field==='title' && !draft.local && raw.length<=120 && /^(?:titulo|se llama)[:\s]+/i.test(value)) {
      args={title:raw.replace(/^[^:\s]+(?: llama)?[:\s]+/i,'')};
    } else if(field==='title' && raw.length<=120 && !/[?¿]/.test(text) && /^(?:llamar|pagar|revisar|entregar|enviar|comprar|buscar|ir|llevar|hacer|preparar|recoger|estudiar|visitar|imprimir|conciliar)\s/i.test(value)) {
      const parsed=scheduleFrom(raw,reference);
      if(parsed?.rest)args={...parsed.args,title:parsed.rest};
    }
    return args ? {kind:'action',action:draft.action,args,resume:true} : null;
  }
  const clearCreate=guess.intent==='aclarar' && /^(?:agendame|recuerdame|apuntame|programame)\s+/.test(value);
  const writing=guess.intent==='crear'||clearCreate?create:guess.intent==='reagendar'?reschedule:null;
  const command=writing && value.match(writing);
  if(!command || /^(?:que|como|cuando|si|cual)\b/.test(value.slice(command[0].length)) && !/^que (?:debo|tengo que|hay que)\s/.test(value.slice(command[0].length)))return null;
  let rest=raw.slice(command[0].length).trim();
  const obligation=fold(rest).match(/^que (?:debo|tengo que|hay que)\s+/);
  if(obligation)rest=rest.slice(obligation[0].length);
  if(/^(?:una nota|un contacto|una persona|una alarma|varios recordatorios)\b/.test(fold(rest)) || /\by (?:reagenda|reprograma|agrega|crea|mueve|cambia|marca|borra|anota|actualiza|repite|busca|dime|llama|avisa)\b/.test(fold(rest)))return null;
  const parsed=scheduleFrom(rest,reference);
  if(!parsed)return null;
  ({rest}=parsed);
  const {args}=parsed;
  if(guess.intent==='reagendar'){
    const id=lookupTask(tasks,rest);
    if(id)args.id=id;
    if(!args.date && !args.time)args.aclarar=parsed.ambiguousTime?'time':'date';
    if(args.date && !args.time)args.aclarar='time';
    return {kind:'action',action:'actualizar_tarea',args};
  }
  const who=fold(rest).match(/(?:^|\s)con\s+(.{1,70})$/);
  if(who){
    if(/\b(?:al|a la|en el|en la)\b/.test(who[1]))return {kind:'reply',topic:'persona',text:'¿Qué persona quieres vincular y cuál es el lugar? Aún no guardé nada.'};
    args.personName=rest.slice(who.index).trim().slice(4).trim();
    if(!/^[\p{L}\s.'-]+$/u.test(args.personName) || /\b(?:con|y)\b/.test(fold(args.personName)))return null;
    rest=rest.slice(0,who.index).trim();
  }
  if(rest && !/^(?:esto|eso|lo|la|un recordatorio|una tarea)$/.test(fold(rest)))args.title=rest;
  return {kind:'action',action:'crear_tarea',args};
}
