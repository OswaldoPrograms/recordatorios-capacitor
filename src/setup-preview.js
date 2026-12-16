import { planLocalTurn } from './local-assistant.js';
import { isCalendarDate } from './reminders.js';
import { replyDay } from './assistant-replies.js';

export function shouldOfferSetup({preferences,ai,tasks,notes,people,chat}){
  return !preferences.setupComplete && !ai.key && !ai.endpoint && !tasks.length && !notes.length && !people.length && !chat.length;
}

export function useExternalAssistant(preferences,ai){
  return preferences.assistantMode!=='local' && !!ai.key;
}

export function previewReminder(text,reference=new Date()){
  const plan=planLocalTurn(text,{reference});
  if(plan?.kind!=='action'||plan.action!=='crear_tarea'||plan.resume)return null;
  const {title,date,time,aclarar}=plan.args;
  return [
    typeof title==='string'&&title.trim()?title.trim():'',
    aclarar!=='date' && isCalendarDate(date)?replyDay(date,reference):'',
    aclarar!=='time' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:''
  ];
}

export function createPreview(root,{hideEmpty=false,drawn=()=>{}}={}){
  const fields=[...root.querySelectorAll('dd')];
  function draw(values){
    fields.forEach((field,index)=>{
      field.textContent=values?.[index]||'—';
      field.classList.toggle('filled',!!values?.[index]);
    });
    if(hideEmpty)root.hidden=!values?.some(Boolean);
    drawn();
  }
  return function update(text,reference=new Date()){
    let result=null;
    if(text?.trim()){
      try{result=previewReminder(text,reference)}
      catch{ /* An incomplete dictation should clear the previous preview. */ }
    }
    draw(result);
  };
}
