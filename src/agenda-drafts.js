import { findPeople } from './people.js';
import { validateReminder, shouldReopenOnReschedule, isCalendarDate, localDateKey, toDateTime } from './reminders.js';
import { taskClashes } from './assistant-view.js';

export const draftActions = new Set(['crear_tarea', 'actualizar_tarea', 'actualizar_persona']);
const taskFields = ['id','title','date','time','notes','priority','tags','repeat','repeatDays','repeatInterval','repeatUnit','personName','personChoice'];
const personFields = ['personName','personChoice','name','relationship','aliases','phone','email','birthday','address','company','notes'];
const repeats = ['none','daily','weekly','monthly','custom_days','interval','last_day'];
const clean = value => typeof value === 'string' ? value.trim() : value;
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
const clockWithoutPeriod = /\ba la(?:s)?\s+(0?[1-9]|1[0-2]|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?::([0-5]\d))?\b(?![:\d])/;

export function hasAmbiguousTime(message) {
  const text=fold(message).replace(/\b([ap])\s*\.\s*m\.?/g,'$1m');
  const clock=text.match(clockWithoutPeriod);
  if (clock) {
    const after=text.slice(clock.index+clock[0].length);
    return !/\b(?:am|pm|(?:de|en|por) la (?:manana|tarde|noche|madrugada))\b/.test(after) &&
      !/\b(?:mediodia|medianoche)\b/.test(text);
  }
  return /\b(?:por|en) la (?:manana|tarde|noche|madrugada)\b/.test(text) &&
    !/\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:mediodia|medianoche|am|pm)\b/.test(text);
}

export function ambiguousTimeChoices(message) {
  const match=fold(message).match(clockWithoutPeriod);
  if(!match || !hasAmbiguousTime(message))return [];
  const words=['uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'];
  const hour=Number(match[1]) || (match[1]==='una' ? 1 : words.indexOf(match[1])+1);
  return [hour%12,hour%12+12].map(value=>String(value).padStart(2,'0')+':'+(match[2]||'00'));
}

export function broadTimeChoices(message){
  const match=fold(message).match(/\b(?:por|en) la (manana|tarde|noche|madrugada)\b/);
  return ({manana:['08:00','09:00','11:00'],tarde:['14:00','16:00','18:00'],noche:['19:00','20:00','22:00'],madrugada:['01:00','03:00','05:00']})[match?.[1]] ?? [];
}

export function latestAgendaDraftEntry(chat, messageId) {
  const end = messageId === undefined ? chat.length-1 : chat.findIndex(message => message.id === messageId);
  for (let i = end; i >= 0; i--) {
    const message = chat[i];
    if (message.role === 'user' && Object.hasOwn(message, 'agendaDraft')) {
      const draft = message.agendaDraft;
      return draft && draftActions.has(draft.action) && draft.args && typeof draft.requestId === 'string'
        ? { sourceId:message.id, draft } : null;
    }
  }
  return null;
}

export const latestAgendaDraft = (chat,messageId) => latestAgendaDraftEntry(chat,messageId)?.draft ?? null;

export function draftSuggestions(draft,{people=[],tasks=[],now=new Date()}={}) {
  if (!draft) return [];
  const choices=[];
  const taskDraft=draft.action!=='actualizar_persona';
  const field=draft.missingField ?? (draft.candidateIds?.length || draft.awaitingPerson ? 'personName' : draft.unresolved);
  const task=tasks.find(item=>item.id===draft.args.id);
  if (field==='date') {
    for (const [offset,label] of [[0,'Hoy'],[1,'Mañana']]) {
      const day=new Date(now);
      day.setDate(day.getDate()+offset);
      const date=localDateKey(day);
      const time=draft.args.time ?? task?.time;
      const elapsed=time && toDateTime({date,time})<=now;
      choices.push({id:'date-'+date,label,content:label,args:{date,...(elapsed ? {aclarar:'time'} : {})}});
    }
    choices.push({id:'pick-date',label:'Elegir fecha'});
  } else if (field==='time') {
    const date=draft.args.date ?? task?.date;
    const clock=new Intl.DateTimeFormat('es-MX',{hour:'numeric',minute:'2-digit',hour12:true});
    const specific=Array.isArray(draft.suggestedTimes) && draft.suggestedTimes.length;
    const defaults=draft.preferredTimes?.length ? draft.preferredTimes : ['09:00','14:00','18:00'];
    const hours=(specific ? draft.suggestedTimes : defaults).filter(time=>date && toDateTime({date,time})>now);
    if (!specific && !hours.length && date===localDateKey(now)) {
      // No offer if rounding up would move the reminder to the following day.
      for (let hour=now.getHours()+1;hour<24 && hours.length<2;hour++) {
        hours.push(`${String(hour).padStart(2,'0')}:00`);
      }
    }
    const clashes = time => taskClashes(tasks,{date,time,id:task?.id}).length>0;
    if (!specific && hours.some(clashes)) {
      const free=new Set(hours.filter(time=>!clashes(time)));
      for(const time of hours.filter(clashes)){
        const hour=Number(time.slice(0,2));
        for(const nearby of [hour-1,hour+1,hour-2,hour+2]){
          const candidate=String(nearby).padStart(2,'0')+':00';
          if(nearby>=0 && nearby<24 && toDateTime({date,time:candidate})>now && !clashes(candidate))free.add(candidate);
        }
      }
      if(free.size)hours.splice(0,hours.length,...[...free].slice(0,3).sort());
    }
    for (const time of hours) {
      const label=clock.format(toDateTime({date,time}));
      choices.push({id:'time-'+time,label:label+(clashes(time)?' · Ya tienes una tarea':''),content:'A las '+label,args:{time}});
    }
  } else if (field==='conflict') {
    const date=draft.args.date ?? task?.date;
    const time=draft.args.time ?? task?.time;
    choices.push({id:'keep-time',label:'Mantener horario',content:'Mantener horario',args:{confirmSchedule:date+'T'+time}});
    const hour=Number(time?.slice(0,2)),minute=time?.slice(3) ?? '00';
    const preferredTimes=[hour-1,hour+1,hour-2,hour+2].filter(value=>value>=0 && value<24)
      .map(value=>String(value).padStart(2,'0')+':'+minute);
    choices.push(...draftSuggestions({...draft,missingField:'time',preferredTimes,suggestedTimes:undefined},{people,tasks,now})
      .filter(choice=>choice.id.startsWith('time-') && choice.args.time!==time && !taskClashes(tasks,{id:task?.id,date,time:choice.args.time}).length).slice(0,3));
  } else if (field==='personName') {
    for (const [index,id] of (draft.candidateIds ?? []).entries()) {
      const contact=people.find(person=>person.id===id);
      if (!contact) continue;
      choices.push({id:'person-'+(index+1),label:`${index+1}. ${contact.name}${contact.relationship ? ' · '+contact.relationship : ''}`,
        content:'Opción '+(index+1)+': '+contact.name,args:{personChoice:index+1}});
    }
    if (taskDraft) choices.push({id:'unassigned',label:'Sin asignar',content:'Sin asignar',args:{personName:''}});
  } else if (field==='repeat') {
    for (const [repeat,label] of [['none','No repetir'],['daily','Cada día'],['weekly','Cada semana']]) {
      choices.push({id:'repeat-'+repeat,label,content:label,args:{repeat}});
    }
  }
  return [...choices,{id:'write',label:'+ Escribir'}];
}

export function resolveDraftSuggestion(draft,id,value,context={}) {
  const option=draftSuggestions(draft,context).find(choice=>choice.id===id);
  if (!option) return null;
  if (id!=='pick-date') return option.args ? option : null;
  const now=context.now ?? new Date();
  if (!isCalendarDate(value) || value < localDateKey(now)) return null;
  const time=draft.args.time ?? context.tasks?.find(item=>item.id===draft.args.id)?.time;
  const elapsed=time && toDateTime({date:value,time})<=now;
  const content='El '+new Intl.DateTimeFormat('es-MX',{dateStyle:'long'}).format(new Date(value+'T12:00'));
  return {content,args:{date:value,...(elapsed ? {aclarar:'time'} : {})}};
}

export function prepareAgendaAction({ action, input, previousDraft, requestId, tasks, people, preferences = {}, now = new Date() }) {
  const fields = action === 'actualizar_persona' ? personFields : taskFields;
  const args = {};
  for (const field of fields) if (Object.hasOwn(previousDraft?.args ?? {}, field)) args[field] = clean(previousDraft.args[field]);
  for (const field of fields) if (Object.hasOwn(input, field)) args[field] = clean(input[field]);
  const origin = previousDraft?.requestId ?? requestId;
  const candidateIds = Array.isArray(previousDraft?.candidateIds) ? previousDraft.candidateIds : [];
  delete args.personChoice;
  let unresolved = ['title','date','time','personName'].includes(input.aclarar) ? input.aclarar
    : previousDraft?.unresolved && !Object.hasOwn(input,previousDraft.unresolved) ? previousDraft.unresolved : undefined;
  let awaitingPerson = !!previousDraft?.awaitingPerson && !Object.hasOwn(input,'personName');
  if (unresolved) delete args[unresolved];
  const hold = (question, candidates = [], selectedPersonId, missingField) => ({
    draft: { action, args, requestId: origin, question, candidateIds: candidates.map(p => p.id),
      ...(selectedPersonId ? { selectedPersonId } : {}), ...(unresolved ? { unresolved } : {}),
      ...(awaitingPerson ? { awaitingPerson:true } : {}), ...(missingField ? {missingField} : {}) },
  });
  const waitForPerson = (question, candidates=[]) => {
    delete args.personName;
    awaitingPerson = true;
    return hold(question,candidates,undefined,'personName');
  };

  const creating = action === 'crear_tarea';
  const editingPerson = action === 'actualizar_persona';
  if (creating && tasks.some(task => task.id === origin)) return { alreadySaved: tasks.find(task => task.id === origin) };
  const existing = action === 'actualizar_tarea' ? tasks.find(task => task.id === args.id) : null;
  if (action === 'actualizar_tarea' && !existing) return hold('¿Qué tarea quieres cambiar? Dime su nombre y, si puedes, su fecha.');

  let selected = unresolved !== 'personName' && !Object.hasOwn(input, 'personName') && previousDraft?.selectedPersonId
    ? people.find(person => person.id === previousDraft.selectedPersonId) : undefined;
  if (!selected && previousDraft?.selectedPersonId && !Object.hasOwn(input,'personName') && !Object.hasOwn(input,'personChoice')) {
    return waitForPerson('La persona elegida ya no está disponible. ¿A quién quieres seleccionar ahora?');
  }
  if (Object.hasOwn(input, 'personChoice')) {
    const choice = input.personChoice;
    selected = Number.isInteger(choice) && choice > 0 ? people.find(p => p.id === candidateIds[choice - 1]) : undefined;
    if (!selected) {
      return waitForPerson('No pude identificar esa opción. ¿Qué persona quieres elegir?', candidateIds.map(id => ({id})));
    }
    awaitingPerson = false;
    if (unresolved === 'personName') unresolved = undefined;
  }
  if (awaitingPerson && !selected) return hold('¿A quién quieres seleccionar? Dime su nombre o apodo.',candidateIds.map(id=>({id})),undefined,'personName');
  if (!selected && (editingPerson || (Object.hasOwn(args,'personName') && args.personName !== ''))) {
    if (typeof args.personName !== 'string' || !args.personName) return hold('¿A qué persona te refieres? Dime su nombre o relación.',[],undefined,'personName');
    const name = fold(args.personName);
    const exact = people.filter(person => fold(person.name) === name);
    const matches = name.includes(' ') && exact.length ? exact : findPeople(people, args.personName, {allowEmpty:false});
    if (!matches.length) return hold(editingPerson
      ? 'No encontré a esa persona. ¿Con qué nombre o apodo está guardada?'
      : 'No encontré a esa persona. ¿Con qué nombre o apodo está guardada? También puedes decir «sin asignar».',[],undefined,'personName');
    if (matches.length > 1) {
      const choices = matches.slice(0,5);
      const labels = choices.map((p,i) => {
        const context=[p.relationship,p.company,p.aliases].filter(Boolean).join(' · ');
        return `${i+1}. ${p.name}${context ? ' ('+context+')' : ''}`;
      });
      return hold(`Encontré varias personas:\n${labels.join('\n')}\n¿Cuál quieres elegir?${matches.length > choices.length ? ' Si no está en la lista, dime su nombre completo.' : ''}`,choices,undefined,'personName');
    }
    [selected] = matches;
  }
  const wait = (question,field) => hold(question,[],selected?.id,field);
  if (editingPerson) {
    const changes = Object.fromEntries(personFields.filter(field => !['personName','personChoice'].includes(field) && Object.hasOwn(args,field)).map(field => [field,args[field]]));
    if (!Object.keys(changes).length) return wait(`¿Qué dato de ${selected.name} quieres cambiar?`);
    if (Object.values(changes).some(value => typeof value !== 'string') || changes.name === '') return wait('¿Qué dato quieres cambiar y cuál es el valor correcto?');
    if (changes.birthday && !isCalendarDate(changes.birthday)) return wait('Esa fecha de cumpleaños no es válida. ¿Cuál es la correcta?');
    return { person: { ...selected, ...changes } };
  }

  if (unresolved) {
    const question = {
      title:'¿Qué título le pongo a la tarea?', date:'¿Para qué fecha quieres agendarla?',
      time:'¿A qué hora exacta quieres agendarla?', personName:'¿A qué persona te refieres? Dime su nombre o relación.'
    }[unresolved];
    return hold(question,[],unresolved === 'personName' ? undefined : selected?.id,unresolved);
  }
  const changes = Object.fromEntries(taskFields.filter(field => !['id','personName','personChoice'].includes(field) && Object.hasOwn(args,field)).map(field => [field,args[field]]));
  if (!creating && !Object.keys(changes).length && !Object.hasOwn(args,'personName') && !selected) return wait('¿Qué quieres cambiar de esa tarea?');
  const item = { ...(existing || { id: origin, notes:'', priority:preferences.defaultPriority || 'medium',
    reminderMinutes:Number(preferences.defaultReminderMinutes || 0), tags:[], repeat:'none', repeatDays:[],
    repeatInterval:1, repeatUnit:'days', personId:'', completed:false, createdAt:now.toISOString() }), ...changes };
  if (selected || args.personName === '') item.personId = selected?.id ?? '';
  const reopened = existing ? shouldReopenOnReschedule(existing,item) : false;
  if (reopened) item.completed = false;
  const error = validateReminder(item, now, { previous: existing });
  if (error) {
    if (error==='Escribe un título.') return wait('¿Qué título le pongo a la tarea?','title');
    if (!item.date || error==='La fecha no es válida.') return wait('¿Para qué fecha quieres agendarla?','date');
    if (!item.time || error==='La hora no es válida.' || error.includes('zona horaria')) return wait('¿A qué hora quieres agendarla?','time');
    return wait('Esa fecha y hora ya pasaron. ¿En qué fecha y hora futuras quieres agendarla?','date');
  }
  if (typeof item.notes !== 'string' || !['low','medium','high'].includes(item.priority) ||
    !Array.isArray(item.tags) || item.tags.some(tag => typeof tag !== 'string')) return wait('¿Qué nota, prioridad o etiquetas quieres guardar?');
  if (!repeats.includes(item.repeat)) return wait('¿Cómo quieres que se repita esta tarea?','repeat');
  if (item.repeat === 'custom_days' && (!Array.isArray(item.repeatDays) || !item.repeatDays.length ||
    item.repeatDays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) return wait('¿En qué días de la semana debe repetirse?');
  if (item.repeat === 'interval' && (!Number.isInteger(item.repeatInterval) || item.repeatInterval < 1 ||
    item.repeatInterval > 365 || !['days','weeks','months'].includes(item.repeatUnit))) return wait('¿Cada cuántos días, semanas o meses debe repetirse?');
  if (!existing || item.date!==existing.date || item.time!==existing.time) {
    const matches=taskClashes(tasks,item);
    const confirmed=previousDraft?.missingField==='conflict' && input.confirmSchedule===item.date+'T'+item.time;
    if (matches.length && !confirmed) {
      return wait(matches.length===1
        ? 'A esa hora ya tienes «'+matches[0].title+'». ¿Mantenemos el horario o prefieres otro?'
        : 'A esa hora ya tienes '+matches.length+' tareas. ¿Mantenemos el horario o prefieres otro?','conflict');
    }
  }
  return { item, existing, reopened, personName:selected?.name };
}
