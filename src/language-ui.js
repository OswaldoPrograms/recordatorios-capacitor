import {buildPrompt,decode,models,proposal,recommend} from './language.js';

const el=(type,text='')=>Object.assign(document.createElement(type),{textContent:text});
const button=(label,onclick)=>Object.assign(el('button',label),{type:'button',className:'secondary',onclick});
const benchmarkKey='luna.language.scores.v1';
const loadScores=()=>{try{return JSON.parse(localStorage.getItem(benchmarkKey))||{}}catch{return {}}};

export function setupLanguage({form,wizard,state,save,toast,changed,isRecording}){
  const native=globalThis.Capacitor?.getPlatform?.()==='android'?globalThis.Capacitor.Plugins?.LocalLanguage:null;
  let status,scores=loadScores(),transfer,job,progress=0,notice='',saving=false;
  const panel=el('section');panel.className='language-panel';form.prepend(panel);
  const label=el('label','Asistente activo'),select=el('select');label.append(select);
  const welcome=wizard.querySelector('[name=languageModel]');
  const options=[['auto','Automático'],...models.map(m=>[m.id,m.name+' · '+m.id.replace('-Instruct','')]),['basic','Comandos básicos']];
  for(const [id,name] of options){
    for(const target of [select,welcome])target.append(new Option(name,id));
  }
  select.append(new Option('IA externa','external'));
  const hint=el('small'),info=el('p'),rows=el('div'),small=wizard.querySelector('[data-language-status]');
  info.setAttribute('role','status');
  const test=button('Probar rendimiento',benchmark);
  const get=wizard.querySelector('[data-language-download]');
  const license=el('a','Licencia de Liquid AI');license.target='_blank';license.rel='noopener noreferrer';
  license.href='https://huggingface.co/LiquidAI/LFM2.5-350M/blob/main/LICENSE';
  panel.append(label,hint,rows,test,info,license);
  const stop=button('Procesando en el dispositivo · Cancelar',cancel);
  stop.className='secondary language-stop';stop.hidden=true;
  document.getElementById('chatForm').before(stop);
  const current=()=>state.preferences.assistantMode==='external'||(!state.preferences.assistantMode&&state.ai.key)?'external':state.preferences.languageModel||'auto';
  const row=id=>status?.models?.find(m=>m.id===id);
  const selected=(id,installed=true)=>id==='auto'?recommend(status,scores,installed):models.find(m=>m.id===id);
  const desc=m=>m.name+' · '+m.id.replace('-Instruct','')+' · '+m.mb+' MB';
  const controls=models.map(m=>{
    const box=el('div');box.className='language-row';
    const title=el('b',desc(m)),detail=el('small'),p=el('progress');
    const action=button('',()=>manage(m));
    box.append(title,action,detail,p);rows.append(box);
    return {m,detail,p,action};
  });
  function draw(){
    const supported=!!status?.available;
    select.value=current();select.disabled=saving||!!job;
    for(const target of [select,welcome])for(const o of target.options)o.disabled=!supported&&!['basic','external','auto'].includes(o.value);
    const target=selected(select.value),suggested=recommend(status,scores,false);
    rows.hidden=test.hidden=license.hidden=!supported;
    info.textContent=notice;info.hidden=!notice;
    const summary=id=>{
      if(id==='external')return 'El chat usa tu proveedor y llave.';
      if(id==='basic')return 'Comandos sin modelo ni conexión.';
      if(!supported)return 'IA generativa no disponible en este dispositivo. Puedes usar comandos básicos.';
      const m=selected(id)||suggested;
      if(!m)return 'No hay suficiente memoria para recomendar un modelo.';
      if(!row(m.id)?.installed)return 'Descarga '+desc(m)+' para usar IA sin internet. Mientras tanto, solo comandos.';
      if(!row(m.id).fits)return 'Memoria insuficiente. Cierra otras aplicaciones o cambia de modelo.';
      return 'IA sin conexión · '+desc(m);
    };
    hint.textContent=summary(select.value);
    for(const {m,detail,p,action} of controls){
      const model=row(m.id),loading=transfer===m.id,score=scores[m.id];
      action.textContent=loading?'Cancelar':model?.installed?'Eliminar':'Descargar';
      action.disabled=!!job||!!transfer&&!loading;
      p.hidden=!loading;p.max=100;p.value=progress;
      detail.textContent=loading?'Descargando · '+progress+' %':[
        target?.id===m.id&&model?.installed&&model.fits?'Activo':model?.installed?'Instalado':'',
        suggested?.id===m.id?'Recomendado':'',
        model&&!model.fits?'Memoria limitada':'',
        score?(score.ms/1000).toFixed(1)+' s · '+(score.ok?'Prueba correcta':'Revisar resultado'):''
      ].filter(Boolean).join(' · ');
    }
    const m=selected(welcome.value)|| (welcome.value==='auto'?suggested:null);
    small.textContent=transfer?'Descargando '+transfer+' · '+progress+' %':summary(welcome.value);
    get.hidden=!supported||!m||!!row(m.id)?.installed;
    get.disabled=!!job||!!transfer&&m?.id!==transfer;
    get.textContent=transfer?'Cancelar descarga':m?'Descargar · '+m.mb+' MB':'Descargar';
    get.onclick=()=>manage(m);
    test.disabled=!!transfer||job?.type==='chat'||!status?.models?.some(m=>m.installed&&m.fits);
    test.textContent=job?.type==='test'?'Cancelar prueba':'Probar rendimiento';
    stop.hidden=job?.type!=='chat';
    changed();
  }
  async function refresh(){
    try{if(native)status=await native.status()}catch{status=null}
    draw();
  }
  function name(){
    const m=selected(current());
    return status?.available&&m&&row(m.id)?.installed&&row(m.id)?.fits?'Luna local · '+m.id.replace('-Instruct',''):'Comandos locales';
  }
  async function manage(m){
    if(!m||!native||job)return;
    try{
      if(transfer===m.id){await native.cancelDownload();return}
      if(transfer)return;
      if(row(m.id)?.installed){
        if(!confirm('¿Eliminar '+desc(m)+'? La agenda se conserva.'))return;
        await native.remove({model:m.id});delete scores[m.id];storeScores();
        notice='Modelo eliminado.';await refresh();return;
      }
      if(!confirm('¿Descargar LFM2.5 '+m.id+' de Liquid AI ('+m.mb+' MB) para usarlo sin internet?'))return;
      transfer=m.id;progress=0;notice='';draw();
      try{
        await native.download({model:m.id});notice='Modelo verificado e instalado.';toast(notice);
      }finally{transfer=null;await refresh()}
    }catch(e){notice=e.message||'No se pudo administrar el modelo.';toast(notice);draw()}
  }
  function storeScores(){try{localStorage.setItem(benchmarkKey,JSON.stringify(scores))}catch{}}
  function cancel(){
    if(job){job.cancelled=true;native.cancel().catch(()=>{})}
  }
  async function benchmark(){
    if(job){cancel();return}
    if(isRecording())return toast('Termina el dictado primero.');
    const token=job={type:'test'};
    try{
      await refresh();
      for(const m of models){
        if(token.cancelled)break;
        if(!row(m.id)?.installed||!row(m.id)?.fits)continue;
        notice='Probando '+m.id+'…';draw();
        try{
          const prompt=buildPrompt({content:'Recuérdame comprar pan mañana a las 17:00'});
          const r=await native.generate({model:m.id,prompt});
          if(token.cancelled)break;
          const out=decode(r.text);
          scores[m.id]={ms:r.elapsedMs,ok:out.accion==='crear'&&/pan/i.test(out.titulo)&&/ma[nñ]ana/i.test(out.dia)&&out.hora.includes('17:00')};
        }catch{if(!token.cancelled)scores[m.id]={ok:false,ms:0}}
        storeScores();await refresh();
      }
      const m=recommend(status,scores);
      notice=token.cancelled?'Prueba cancelada.':m&&scores[m.id]?.ok?'Recomendación: '+desc(m):'Ningún modelo superó la prueba. Puedes elegir uno manualmente.';
    }finally{job=null;draw()}
  }
  async function interpret(context){
    const id=state.preferences.languageModel||'auto',basic=context.base;
    if(!native||id==='basic'||context.message.content.length>850)return basic;
    if(job||isRecording())return basic||{kind:'reply',text:'Termina el dictado o la prueba y vuelve a intentarlo.'};
    const token=job={type:'chat'};
    try{
      await refresh();
      const m=selected(id);
      if(!status?.available||!m||!row(m.id)?.installed||!row(m.id)?.fits)
        return basic||{kind:'reply',text:status?.models?.some(x=>x.installed)?'El modelo no está disponible. Revisa la memoria y la selección en Ajustes.':'Descarga un modelo en Ajustes › Asistente de IA para interpretar mensajes más complejos.'};
      if(!token.cancelled){
        const prompt=buildPrompt(context.message,state.chat,context.draft);
        const answer=await native.generate({model:m.id,prompt});
        if(!token.cancelled)return proposal(answer.text,context)||basic;
      }
    }catch(e){
      if(!token.cancelled)return basic||{kind:'reply',text:'No pude interpretar el mensaje localmente. Prueba una frase más corta o cambia el modelo.'};
    }finally{job=null;draw()}
    return {kind:'reply',text:'Consulta cancelada. No hice cambios.'};
  }
  select.onchange=async()=>{
    const id=select.value;
    if(id==='external'&&!state.ai.key){toast('Guarda primero tu llave de IA externa.');draw();return}
    saving=true;select.disabled=true;
    try{
      await save(id==='external'?{assistantMode:'external'}:{assistantMode:'local',languageModel:id});
      notice='';await refresh();
    }catch(e){toast(e.message)}
    finally{saving=false;draw()}
  };
  welcome.onchange=draw;
  if(native)Promise.resolve(native.addListener('modelProgress',e=>{
    if(e.id===transfer){progress=Math.min(99,Math.floor(100*e.received/e.total));draw()}
  })).catch(()=>{});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();else refresh()});
  return {refresh,interpret,cancel,name,busy:()=>!!job};
}
