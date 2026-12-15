import { planLocalTurn } from './local-assistant.js';
import { isCalendarDate } from './reminders.js';
import { replyDay } from './assistant-replies.js';

export function shouldOfferSetup({preferences,ai,tasks,notes,people,chat}){
  return !preferences.setupComplete && !ai.key && !ai.endpoint && !tasks.length && !notes.length && !people.length && !chat.length;
}

export function useExternalAssistant(preferences,ai){
  return preferences.assistantMode!=='local' && !!ai.key;
}

export function previewReminder(model,text,reference=new Date()){
  const plan=planLocalTurn(model,text,{reference});
  if(plan?.kind!=='action'||plan.action!=='crear_tarea'||plan.resume)return null;
  const {title,date,time,aclarar}=plan.args;
  return [
    typeof title==='string'&&title.trim()?title.trim():'',
    aclarar!=='date' && isCalendarDate(date)?replyDay(date,reference):'',
    aclarar!=='time' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:''
  ];
}

export function createPreview(root,{loadModel,hideEmpty=false,drawn=()=>{}}){
  const fields=[...root.querySelectorAll('dd')];
  let version=0;
  function draw(values){
    fields.forEach((field,index)=>{
      field.textContent=values?.[index]||'—';
      field.classList.toggle('filled',!!values?.[index]);
    });
    if(hideEmpty)root.hidden=!values?.some(Boolean);
    drawn();
  }
  return async function update(text,reference=new Date()){
    const request=++version;
    if(!text?.trim()){draw(null);return;}
    let result;
    try{result=previewReminder(await loadModel(),text,reference);}catch{}
    if(request===version)draw(result);
  };
}
