import { isCalendarDate, localDateKey } from './reminders.js';

export function taskClashes(tasks,{date,time,id}){
  return tasks.filter(task=>task.id!==id && !task.completed && task.date===date && task.time===time);
}

export function agendaOverview(tasks,now=new Date()){
  const day=localDateKey(now);
  return {
    today:tasks.filter(task=>!task.completed && task.date===day).length,
    overdue:tasks.filter(task=>!task.completed && isCalendarDate(task.date) && task.date<day).length
  };
}

export const displayDay = date => isCalendarDate(date)
  ? new Intl.DateTimeFormat('es-MX',{weekday:'short',day:'numeric',month:'long',year:'numeric'}).format(new Date(date+'T12:00'))
  : '';

export function draftSummary(draft,{people=[],tasks=[]}={}){
  const args=draft.args;
  const missing=draft.missingField || draft.unresolved;
  const personDraft=draft.action==='actualizar_persona';
  const task=tasks.find(item=>item.id===args.id);
  const contact=people.find(item=>item.id===(draft.selectedPersonId ?? (missing==='personName' || Object.hasOwn(args,'personName') ? undefined : task?.personId)));
  const title=personDraft ? contact?.name || args.personName || 'Actualizar contacto' :
    (missing==='title' ? '' : typeof args.title==='string' ? args.title : task?.title) || 'Recordatorio sin título';
  const date=displayDay(args.date ?? task?.date);
  const time=args.time ?? task?.time;
  const contactLabel=missing==='personName' ? (args.personName ? 'Por confirmar: '+args.personName : 'Por confirmar') :
    contact?.name || (args.personName === '' ? 'Sin asignar' : args.personName || '—');
  return {
    title,
    rows:personDraft ? [['Persona',contactLabel]] : [
      ['Fecha',missing==='date' ? 'Por definir' : date || 'Por definir'],
      ['Hora',missing==='time' ? 'Por definir' : /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : 'Por definir'],
      ['Persona',contactLabel]
    ]
  };
}

function snapshotTask(task){
  if(!task)return null;
  return Object.fromEntries(Object.keys(task).filter(key=>task[key]!==undefined).sort().map(key=>[key,structuredClone(task[key])]));
}

export function makeTaskReceipt(task,previous){
  return {id:task.id,after:snapshotTask(task),before:snapshotTask(previous)};
}

export function canUndoTask(tasks,receipt){
  if (!receipt || receipt.undone || receipt.after?.id!==receipt.id ||
      (receipt.before && receipt.before.id!==receipt.id))return false;
  const current=tasks.find(task=>task.id===receipt.id);
  return !!current && JSON.stringify(snapshotTask(current))===JSON.stringify(receipt.after);
}

export function undoTaskChange(tasks,receipt){
  if(!canUndoTask(tasks,receipt))return null;
  return receipt.before
    ? tasks.map(task=>task.id===receipt.id?receipt.before:task)
    : tasks.filter(task=>task.id!==receipt.id);
}
