import { validateReminder } from './reminders.js';

export function reviewTransfer(text, existing, now=new Date()) {
  if(typeof text!=='string'||text.length>150000)throw Error('Archivo demasiado grande.');
  const packet=JSON.parse(text);
  if(packet?.format!=='luna-connect/1'||!Array.isArray(packet.tasks)||!packet.tasks.length||packet.tasks.length>50)
    throw Error('Elige un envío de Luna Connect con entre 1 y 50 tareas.');
  const key=t=>JSON.stringify([t.title.trim().toLowerCase(),t.date,t.time]);
  const seen=new Set(existing.map(key));
  const ids=new Set(existing.map(t=>t.id));
  return packet.tasks.map(t=>{
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(t?.id)||
       typeof t.title!=='string'||!t.title.trim()||t.title.length>100||
       typeof t.notes!=='string'||t.notes.length>500||typeof t.date!=='string'||typeof t.time!=='string')
      throw Error('El envío contiene datos no válidos.');
    const item={id:'connect-'+t.id,title:t.title.trim(),notes:t.notes.trim(),date:t.date,time:t.time,
      completed:false,repeat:'none',personId:'',tags:[],priority:'medium',reminderMinutes:0,createdAt:now.toISOString()};
    const issue=validateReminder(item,now)||(seen.has(key(item))||ids.has(item.id)?'Duplicada':'');
    if(!issue){seen.add(key(item));ids.add(item.id)}
    return {item,issue};
  });
}

export function setupConnect({disclosure,existing,accept}) {
  const card=document.createElement('section');
  card.className='settings-card';
  card.innerHTML='<p>Revisa las tareas antes de guardarlas. Se usa la hora local del teléfono.</p><div class="backup-actions"><button class="secondary" type="button">Elegir archivo de Luna Connect</button><input type="file" accept=".json,application/json" hidden></div><label>O pega el envío<textarea rows="2" maxlength="150000"></textarea></label><button type="button" class="secondary">Revisar</button><div role="status"></div><div class="entries"></div><button type="button" class="primary" hidden>Guardar seleccionadas</button>';
  document.querySelector('.appearance-card').before(card);
  disclosure(card,'Luna Connect','Recibir tareas de la web');
  const [pick,review,save]=card.querySelectorAll('button');
  const file=card.querySelector('input'), box=card.querySelector('textarea');
  const list=card.querySelector('.entries'), result=card.querySelector('[role=status]');
  function clear(){save.hidden=true;save.onclick=null;list.replaceChildren();result.textContent=''}
  box.oninput=clear;
  pick.onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];file.value='';
    if(!f)return;
    clear();box.value='';
    try{
      if(f.size>150000)throw Error('Archivo demasiado grande.');
      box.value=await f.text();
      review.click();
    }catch(e){result.textContent=e.message}
  };
  review.onclick=()=>{
    clear();
    try{
      const rows=reviewTransfer(box.value,existing());
      const selected=new Set();
      for(const {item,issue} of rows){
        const row=document.createElement('label'), check=document.createElement('input');
        check.type='checkbox';check.disabled=!!issue;check.style.width='auto';
        row.style.cssText='display:flex;align-items:start;gap:10px;margin:12px 0;overflow-wrap:anywhere;white-space:pre-line';
        row.append(check,document.createTextNode([item.title,item.date+' · '+item.time,item.notes,issue].filter(Boolean).join('\n')));
        list.append(row);
        check.onchange=()=>{if(check.checked)selected.add(item.id);else selected.delete(item.id);save.disabled=!selected.size};
      }
      save.hidden=!rows.some(r=>!r.issue);save.disabled=true;
      save.onclick=async()=>{
        if(!selected.size||save.disabled)return;
        save.disabled=review.disabled=pick.disabled=box.disabled=true;
        try{
          const items=reviewTransfer(box.value,existing()).filter(r=>!r.issue&&selected.has(r.item.id)).map(r=>r.item);
          if(items.length!==selected.size)throw Error('Revisa otra vez: hay tareas vencidas o duplicadas.');
          await accept(items);
          clear();box.value='';result.textContent='Tareas guardadas: '+items.length;
        }catch(e){clear();result.textContent=e.message||'Revisa tu agenda antes de reintentar.'}
        finally{review.disabled=pick.disabled=box.disabled=false}
      };
    }catch(e){result.textContent=e instanceof SyntaxError?'El contenido no es un envío válido.':e.message}
  };
}
