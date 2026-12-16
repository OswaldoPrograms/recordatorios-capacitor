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

const consent='connect.auto.v1', history='connect.accepted.v1';
export function resetTrust(local=localStorage){
  local.removeItem(consent);
}
export function rememberAccepted(items,local=localStorage){
  const accepted=JSON.parse(local.getItem(history)||'{}');
  const today=new Date();
  for(const [id,due] of Object.entries(accepted))if(new Date(due)<=today)delete accepted[id];
  for(const t of items)if(t.id?.startsWith('connect-'))accepted[t.id]=t.date+'T'+t.time;
  local.setItem(history,JSON.stringify(accepted));
}
export function trustedBatch(text,existing,local=localStorage,now=new Date()){
  if(local.getItem(consent)!=='yes'||local.getItem('connect.sync.enabled')!=='yes')return [];
  const seen=JSON.parse(local.getItem(history)||'{}');
  const tasks=readInbox(text,existing,now).filter(t=>!seen['connect-'+t.id]).slice(0,50);
  if(!tasks.length)return [];
  return reviewTransfer(JSON.stringify({format:'luna-connect/1',tasks}),existing,now).filter(r=>!r.issue).map(r=>r.item);
}
export function setupConnect({disclosure,existing,accept,open,toast,blocked=()=>false}) {
  const card=document.createElement('section');
  card.className='settings-card';
  card.innerHTML='<p>Hora local del teléfono</p><div class="backup-actions"><button class="secondary" type="button">Elegir archivo de Luna Connect</button><input type="file" accept=".json,application/json" hidden></div><label>O pega el envío<textarea rows="2" maxlength="150000"></textarea></label><button type="button" class="secondary">Revisar</button><div role="status"></div><div class="entries"></div><button type="button" class="primary" hidden>Guardar seleccionadas</button>';
  document.querySelector('.appearance-card').before(card);
  const section=disclosure(card,'Luna Connect','Recibir tareas de la web');
  const [pick,review,save]=card.querySelectorAll('button');
  const file=card.querySelector('input'), box=card.querySelector('textarea');
  const list=card.querySelector('.entries'), result=card.querySelector('[role=status]');
  let saving=false;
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
  review.onclick=()=>preview(box.value);
  function preview(text,afterSave=()=>{}){
    if(saving)return;
    clear();
    try{
      const rows=reviewTransfer(text,existing());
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
        if(saving||!selected.size||save.disabled||document.hidden||!document.querySelector('#lockOverlay').hidden)return;
        saving=true;
        save.disabled=review.disabled=pick.disabled=box.disabled=true;
        try{
          const items=reviewTransfer(text,existing()).filter(r=>!r.issue&&selected.has(r.item.id)).map(r=>r.item);
          if(items.length!==selected.size)throw Error('Revisa otra vez: hay tareas vencidas o duplicadas.');
          if(blocked())throw Error('Espera a que termine la restauración.');
          await accept(items);
          try{rememberAccepted(items)}catch{resetTrust()}
          clear();box.value='';afterSave();result.textContent='Tareas guardadas: '+items.length;
        }catch(e){clear();result.textContent=e.message||'Revisa tu agenda antes de reintentar.'}
        finally{saving=false;review.disabled=pick.disabled=box.disabled=false}
      };
    }catch(e){result.textContent=e instanceof SyntaxError?'El contenido no es un envío válido.':e.message}
  }
  const plugin=globalThis.Capacitor?.Plugins?.LunaConnect;
  if(!plugin||!globalThis.Capacitor.isNativePlatform?.())return ()=>{};
  const auto=document.createElement('div');
  auto.innerHTML='<div class="backup-actions"><button type="button" class="primary">Vincular cuenta</button><button type="button" class="secondary">Actualizar</button><button type="button" class="secondary">Pausar</button></div><label class="check-option"><input type="checkbox" data-trust><span>Aceptar tareas automáticamente</span></label><p class="form-help" role="status"></p><button type="button" class="secondary" hidden>Revisar propuestas</button>';
  card.prepend(auto);
  const [link,refresh,pause,show]=auto.querySelectorAll('button');
  const info=auto.querySelector('p'), summary=section.querySelector('small');
  const key='connect.sync.enabled', trust=auto.querySelector('[data-trust]');
  let revision=0;
  function revoke(){
    revision++;resetTrust();trust.checked=false;entries=[];batch='';pendingShare='';clear();box.value='';display();
  }
  trust.onchange=()=>{
    if(!trust.checked){resetTrust();return}
    if(!enabled()||!unlocked()||blocked()||!confirm('¿Guardar sin preguntar las propuestas pendientes y futuras de Luna Connect? Los archivos y envíos compartidos siempre requieren confirmación.')){
      trust.checked=false;return;
    }
    try{rememberAccepted(existing());localStorage.setItem(consent,'yes')}
    catch{trust.checked=false;resetTrust();toast('No se pudo activar la confianza.');return}
    if(batch&&origin==='Luna Connect'&&!box.value){clear();batch=''}
    if(!list.childElementCount&&!box.value&&origin!=='Compartido')sync(false,true);
    else info.textContent='Termina la revisión actual antes de actualizar.';
  };
  let busy=false, ready=false, last=0, entries=[], origin='', batch='', pendingShare='';
  const unlocked=()=>ready&&!document.hidden&&document.querySelector('#lockOverlay').hidden;
  const enabled=()=>localStorage.getItem(key)==='yes';
  function display(){
    trust.checked=enabled()&&localStorage.getItem(consent)==='yes';
    trust.disabled=!enabled()||busy||saving;
    pause.hidden=!enabled();refresh.hidden=!enabled();
    link.textContent=enabled()?'Volver a vincular':'Vincular cuenta';
    const count=entries.length;
    summary.textContent=count?count+' por revisar':'Recibir tareas de la web';
    show.hidden=!count;
    show.textContent='Revisar propuestas ('+Math.min(50,count)+')';
    info.textContent=count?origin+' · '+count+' por revisar':enabled()?'Sin propuestas nuevas.':'Vincula para consultar al abrir Luna. También puedes usar Compartir desde el navegador.';
  }
  function present(){
    if(!unlocked()||saving||!entries.length)return;
    if((box.value||list.childElementCount)&&!confirm('¿Cambiar la revisión actual por las propuestas recibidas?'))return;
    box.value='';
    const snapshot=entries.slice(0,50);
    batch=JSON.stringify({format:'luna-connect/1',tasks:snapshot});
    preview(batch,()=>{
      entries=available(entries,existing());
      batch='';display();
    });
    open();section.open=true;
    requestAnimationFrame(()=>section.scrollIntoView({block:'start'}));
  }
  show.onclick=present;
  pause.onclick=()=>{
    localStorage.removeItem(key);resetTrust();entries=[];last=0;
    if(batch){clear();batch=''}
    display();info.textContent='Consulta automática pausada. La sesión web puede seguir abierta.';
  };
  async function sync(interactive=false,force=false){
    if(!unlocked()||busy||saving||blocked()||(!interactive&&!enabled()))return;
    if(!navigator.onLine){info.textContent='Sin conexión. Se consultará al volver a tener Internet.';return}
    if(!force&&(Date.now()-last<15000||list.childElementCount||origin==='Compartido'&&entries.length))return;
    if(force&&origin==='Compartido'&&entries.length&&!confirm('¿Sustituir el envío compartido por la bandeja web?'))return;
    if(interactive){resetTrust();trust.checked=false;entries=[];if(batch&&!box.value){clear();batch=''}}
    const version=revision;
    busy=trust.disabled=link.disabled=refresh.disabled=pause.disabled=true;
    last=Date.now();info.textContent='Consultando Luna Connect…';
    try{
      const {text}=await plugin.sync({interactive});
      if(!unlocked()||blocked()||revision!==version){last=0;return}
      if(!interactive&&!box.value&&!list.childElementCount&&trust.checked){
        const batchItems=trustedBatch(text,existing());
        if(batchItems.length){
          saving=review.disabled=pick.disabled=box.disabled=true;
          try{
            await accept(batchItems);
            try{rememberAccepted(batchItems)}catch{resetTrust()}
            if(unlocked())toast('Luna Connect · Tareas guardadas: '+batchItems.length);
          }finally{saving=review.disabled=pick.disabled=box.disabled=false}
        }
      }
      const seen=JSON.parse(localStorage.getItem(history)||'{}');
      const next=readInbox(text,existing()).filter(t=>!seen['connect-'+t.id]);
      const changed=next.some(t=>!entries.some(x=>x.id===t.id));
      if(interactive)localStorage.setItem(key,'yes');
      entries=next;origin='Luna Connect';
      display();
      if(unlocked()&&changed)toast('Nuevas propuestas en Ajustes › Luna Connect');
      if(unlocked()&&force&&entries.length&&!box.value&&!list.childElementCount)present();
    }catch(e){info.textContent=e.message||'No se pudo consultar la bandeja.'}
    finally{busy=link.disabled=refresh.disabled=pause.disabled=false;trust.disabled=!enabled();trust.checked=enabled()&&localStorage.getItem(consent)==='yes'}
  }
  link.onclick=()=>sync(true,true);refresh.onclick=()=>sync(false,true);
  let receiving=false;
  async function resume(){
    if(!unlocked()||receiving||busy||blocked())return;
    receiving=true;
    try{
      if(!pendingShare)pendingShare=(await plugin.takeShare()).text||'';
      if(!unlocked()||saving||blocked())return;
      if(pendingShare){
        const text=pendingShare;pendingShare='';
        reviewTransfer(text,existing());
        entries=available(JSON.parse(text).tasks,existing());
        origin='Compartido';display();
        if(entries.length)present();else toast('No hay tareas nuevas con fecha futura.');
        return;
      }
      await sync();
    }catch{toast('No se pudo recibir el envío de Luna Connect.')}
    finally{receiving=false}
  }
  display();
  plugin.addListener('incoming',()=>setTimeout(resume,400));
  window.addEventListener('online',()=>{last=0;resume()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(resume,650)});
  section.addEventListener('toggle',()=>{if(section.open&&enabled())resume()});
  return Object.assign(()=>{ready=true;resume()},{revoke,isSaving:()=>saving});
}

export function available(tasks,existing,now=new Date()){
  const seen=new Set(), result=[];
  for(let i=0;i<tasks.length;i+=50){
    const chunk=tasks.slice(i,i+50);
    const rows=reviewTransfer(JSON.stringify({format:'luna-connect/1',tasks:chunk}),existing,now);
    rows.forEach(({item,issue},j)=>{
      const k=JSON.stringify([item.title.toLowerCase(),item.date,item.time]);
      if(issue||seen.has(k)||seen.has(item.id))return;
      seen.add(k);seen.add(item.id);result.push(chunk[j]);
    });
  }
  return result;
}

export function readInbox(text,existing,now=new Date()){
  const data=JSON.parse(text);
  if(data?.format!=='luna-inbox/1'||!Array.isArray(data.tasks)||data.tasks.length>500)throw Error('Actualiza la bandeja web.');
  return available(data.tasks,existing,now);
}
