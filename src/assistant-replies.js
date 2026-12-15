import { isCalendarDate, localDateKey, weekRange } from './reminders.js';

const dayFormat = new Intl.DateTimeFormat('es-MX',{weekday:'long',day:'numeric',month:'long'});
const fullDayFormat = new Intl.DateTimeFormat('es-MX',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const isTime = time => typeof time==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const name = value => typeof value==='string' ? value.trim().replace(/\s+/g,' ') : '';
const quote = value => `«${name(value)}»`;
const capitalize = text => text.charAt(0).toUpperCase()+text.slice(1);

function dayOffset(reference, offset) {
  const day=new Date(+reference);
  day.setDate(day.getDate()+offset);
  return localDateKey(day);
}

export function replyDay(date,reference=new Date()) {
  if(!isCalendarDate(date))return '';
  for(const [offset,label] of [[-1,'ayer'],[0,'hoy'],[1,'mañana'],[2,'pasado mañana']]){
    if(date===dayOffset(reference,offset))return label;
  }
  const day=new Date(`${date}T12:00`);
  return 'el '+(day.getFullYear()===reference.getFullYear()?dayFormat:fullDayFormat).format(day);
}

const atTime = time => isTime(time) ? `${time==='01:00'?'a la':'a las'} ${time}` : '';
const when = (date,time,reference) => [replyDay(date,reference),atTime(time)].filter(Boolean).join(' ');

export function taskWhenReply(task,reference) {
  const schedule=when(task.date,task.time,reference);
  return schedule ? `«${name(task.title)}» ${task.completed?'estaba prevista para':'está en tu agenda para'} ${schedule}.`
    : `No veo una fecha ni una hora para ${quote(task.title)}.`;
}

export function agendaReply(plan,matches,reference,groups=null) {
  if(groups){
    const lines=groups.map(({time,total,tasks})=>`${time}: ${tasks.map(task=>name(task.title)).join('; ')||'sin tareas'}${total>tasks.length?` y ${total-tasks.length} más`:''}.`);
    return `Revisé las dos horas posibles:\n\n${lines.join('\n')}`;
  }
  const {dateFrom,dateTo,status}=plan.args;
  const sameDay=dateFrom && dateFrom===dateTo;
  const week=dateFrom && dateTo && weekRange(localDateKey(reference));
  const period=sameDay?replyDay(dateFrom,reference):week && week.start===dateFrom && week.end===dateTo?'esta semana':'';
  const time=atTime(plan.times?.[0]);
  const part=plan.daypart && ({'06:00':'por la mañana','12:00':'por la tarde','19:00':'por la noche','00:00':'de madrugada'})[plan.daypart[0]];
  const slot=[period,time||part].filter(Boolean).join(' ');
  const count=matches.length;
  if(!count){
    const kind=status==='completed'?'tareas terminadas':status==='pending'?'tareas pendientes':'tareas';
    return `No veo ${kind}${slot?` ${slot}`:(dateFrom||dateTo?' en ese periodo':' en tu agenda')}.`;
  }
  if(count===1){
    const [task]=matches;
    const schedule=when(task.date,task.time,reference);
    return `Encontré una tarea${status==='pending'?' pendiente':status==='completed'?' terminada':''}: ${quote(task.title)}${schedule?` ${schedule}`:''}${task.completed&&status!=='completed'?' (ya la marcaste como terminada)':''}.`;
  }
  const summary=`Encontré ${count} tareas${status==='pending'?' pendientes':status==='completed'?' terminadas':''}${slot?` ${slot}`:''}.`;
  const lines=matches.slice(0,8).map(task=>{
    const day=sameDay?'':replyDay(task.date,reference);
    const schedule=[day,task.time].filter(Boolean).join(', ');
    return `• ${schedule?`${capitalize(schedule)} — `:''}${name(task.title)}${task.completed&&status!=='completed'?' (terminada)':''}`;
  });
  return `${summary}\n\n${lines.join('\n')}${count>lines.length?`\n\nPuedes ver ${count-lines.length===1?'la que falta':'las '+(count-lines.length)+' que faltan'} en Tareas.`:''}`;
}

export function notesReply(count,query,visible){
  const topic=name(query)?` sobre ${quote(query)}`:'';
  if(!count)return `No encontré ninguna nota${topic}. ¿Con qué otra palabra quieres que la busque?`;
  if(count===1)return `Encontré una nota${topic}. Te la dejo aquí.`;
  return `Encontré ${count>visible?'varias':count} notas${topic}.${count>visible?` Aquí están las primeras ${visible}.`:''} Puedes decirme cuál quieres leer.`;
}

export function noteContentReply(note){
  if(!note.content)return `${quote(note.title)} no tiene texto.`;
  return `Esto es lo que anotaste en ${quote(note.title)}:\n\n${note.content}${note.contentTruncated?'\n\nPuedes abrir la nota para leer el resto.':''}`;
}

export function draftReplyText(draft,{tasks=[],people=[],reference=new Date(),recap=false}={}) {
  const args=draft.args??{};
  const field=draft.missingField;
  const task=args.id && tasks.find(item=>item.id===args.id);
  const title=name(args.title??task?.title);
  const target=title?quote(title):'el recordatorio';
  const date=replyDay(args.date??task?.date,reference);
  const time=args.time??task?.time;
  if(field==='personMeaning' && draft.personMeaning==='mother' && title){
    const schedule=when(args.date,args.time,reference);
    return `Tengo ${target}${schedule?` para ${schedule}`:''}. Cuando dijiste «mi ama», ¿te referías a «mi mamá»? Aún no guardé nada.`;
  }
  if(field==='confirm' && draft.action!=='actualizar_persona'){
    const schedule=when(args.date??task?.date,time,reference);
    const contactId=draft.selectedPersonId ?? (!Object.hasOwn(args,'personName') ? task?.personId : null);
    const contact=contactId && people.find(person=>person.id===contactId);
    if(!title||!schedule)return draft.question;
    const withContact=contact?` con ${name(contact.name)}`:'';
    const line=recap?`Habíamos dejado ${target} para ${schedule}${withContact}, a falta de tu confirmación.`:
      draft.action==='actualizar_tarea'?`${target} quedaría para ${schedule}${withContact}.`:`Tengo listo el recordatorio de ${target} para ${schedule}${withContact}.`;
    return `${line} ¿Guardamos ${draft.action==='actualizar_tarea'?'el cambio':'el recordatorio'}?`;
  }
  if(draft.wording==='date'){
    const detail=title?` ${target}`:'';
    return `¿Para qué día quieres ${draft.action==='actualizar_tarea'?'mover':'agendar'}${detail||' el recordatorio'}${isTime(time)?` ${atTime(time)}`:''}?`;
  }
  if(draft.wording==='time'){
    const [first,second]=Array.isArray(draft.suggestedTimes)?draft.suggestedTimes:[];
    const detail=title?` para ${target}${date?` ${date}`:''}`:date?` ${date}`:'';
    if(isTime(first) && isTime(second))return `Me falta la hora exacta${detail}. ¿Te refieres a las ${first} o a las ${second}?`;
    return `¿A qué hora exacta quieres que te avise${detail}?`;
  }
  if(draft.wording==='title'){
    const ack=isTime(args.time)?`Anoté las ${args.time}${date?` para ${date}`:''}. `:date?`Tengo la fecha: ${date}. `:'';
    return `${ack}¿Qué tarea quieres que te recuerde?`;
  }
  return draft.question;
}

export function taskSavedReply(task,{updated=false,reopened=false,contact,reference}={}){
  const schedule=when(task.date,task.time,reference);
  return `${updated?'Actualicé':'Agendé'} ${quote(task.title)}${schedule?` para ${schedule}`:''}${contact?` con ${name(contact)}`:''}. ${reopened?'Volvió a quedar pendiente.':''}`.trimEnd();
}

export function incompleteReply(draft,context){
  if(draft)return `No entendí bien esa parte. ${draftReplyText(draft,context)}`;
  return 'No estoy segura de qué necesitas. ¿Quieres que revise tu agenda, busque una nota o prepare un recordatorio?';
}
