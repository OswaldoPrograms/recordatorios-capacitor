import { createPreview } from './setup-preview.js';

const example='Recuérdame revisar la balanza mañana a las 6 de la tarde';
export const previewFields='<dl class="luna-capture-fields"><div><dt>Recordatorio</dt><dd>—</dd></div><div><dt>Día</dt><dd>—</dd></div><div><dt>Hora</dt><dd>—</dd></div></dl>';

import { MODES } from './voice.js';

export function createOnboarding({presets,settings,save}){
  const dialog=document.createElement('dialog');
  dialog.className='luna-onboarding';
  dialog.setAttribute('aria-labelledby','luna-setup-title');
  dialog.innerHTML=`<div class="luna-setup-card">
    <header><img src="icons/icon.svg" alt="" width="38" height="38"><b>Luna</b><small data-position></small><button type="button" class="icon-button" aria-label="Cerrar" data-close-setup>×</button></header>
    <div class="setup-meter" aria-hidden="true"><i></i><i></i><i></i></div>
    <h2 id="luna-setup-title" tabindex="-1"></h2>
    <section data-step>
      <div class="setup-tabs"><button type="button" data-mode="local">Local</button><button type="button" data-mode="external">Externa</button></div>
      <div data-local>
        <label>Modelo sin conexión<select name="languageModel"></select></label>
        <small data-language-status role="status"></small>
        <button type="button" class="secondary" data-language-download hidden>Descargar</button>
        <details><summary>Probar comandos básicos</summary>
        <label>Tu frase<textarea rows="2" maxlength="500"></textarea></label>
        <button type="button" class="secondary" data-example>Usar ejemplo</button>
        <div class="setup-voice"><button type="button" class="secondary" data-mic hidden>Dictar</button><button type="button" class="secondary" data-voice-download hidden>Descargar Tiny</button><small data-voice-status></small></div>
        <div data-preview>${previewFields}</div></details>
      </div>
      <div data-provider hidden>
        <label>Proveedor<select name="provider"><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="custom">Otro compatible</option></select></label>
        <label>Modelo<input name="model" autocomplete="off"></label>
        <label>Llave API<input name="key" type="password" autocomplete="off"></label>
        <label data-url>URL del servicio<input name="endpoint" type="url"></label>
      </div>
    </section>
    <section data-step hidden>
      <label>Modo<select name="voiceMode"><option value="">Configurar después</option>${Object.entries(MODES).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')}</select></label>
      <div data-api hidden>
        <label>URL de transcripción<input type="url" name="transcriptionEndpoint"></label>
        <label>Modelo<input name="transcriptionModel"></label>
        <label>Llave de transcripción<input name="transcriptionKey" type="password" autocomplete="off"></label>
      </div>
      <div data-device hidden><small data-model-info></small><button type="button" class="secondary" data-get></button></div>
    </section>
    <section data-step hidden>
      <label>Tu nombre<input name="ownerName" autocomplete="given-name" maxlength="80"></label>
      <label>Prioridad<select name="defaultPriority"></select></label>
      <label>Aviso<select name="defaultReminderMinutes"></select></label>
      <label>Memoria opcional<textarea name="customMemory" rows="2"></textarea></label>
    </section>
    <p class="form-error" data-error role="status" hidden></p>
    <div class="setup-actions"><button type="button" class="secondary" data-back>Atrás</button><button type="button" class="primary" data-go>Siguiente</button></div>
  </div>`;
  document.body.append(dialog);
  const $=sel=>dialog.querySelector(sel), all=sel=>[...dialog.querySelectorAll(sel)];
  const field=name=>$('[name="'+name+'"]'), value=name=>field(name).value.trim();
  for(const k of ['defaultPriority','defaultReminderMinutes'])field(k).innerHTML=document.getElementById(k).innerHTML;
  const error=$('[data-error]'),input=$('textarea'),update=createPreview($('[data-preview]'));
  const back=$('[data-back]'),go=$('[data-go]'),download=$('[data-get]'),modelInfo=$('[data-model-info]');
  let step=0,mode='local',busy=false,status,transfer;
  const voice=field('voiceMode');
  function setMode(next){
    mode=next;error.hidden=true;
    for(const b of all('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    $('[data-local]').hidden=mode!=='local';$('[data-provider]').hidden=mode==='local';
    if(mode!=='local')onboarding.cancelVoice?.();
  }
  function show(n){
    step=n;error.hidden=true;
    if(n!==0)onboarding.cancelVoice?.();
    all('[data-step]').forEach((el,i)=>el.hidden=i!==n);
    all('.setup-meter i').forEach((el,i)=>el.classList.toggle('done',i<=n));
    $('[data-position]').textContent=(n+1)+' de 3';
    $('#luna-setup-title').textContent=['Tu asistente','Dictado de voz','Tus preferencias'][n];
    back.hidden=!n;go.textContent=n===2?'Entrar a Luna':'Siguiente';
    dialog.scrollTop=0;$('#luna-setup-title').focus({preventScroll:true});
  }
  function model(){
    const models=status?.models||[];
    if(voice.value==='auto')return models.find(m=>m.installed&&m.fits)||models.find(m=>m.id==='tiny');
    return models.find(m=>m.id===voice.value);
  }
  function drawVoice(){
    const local=!!voice.value&&voice.value!=='api',m=model();
    $('[data-api]').hidden=voice.value!=='api';$('[data-device]').hidden=!local;
    for(const opt of voice.options)opt.disabled=!!opt.value&&opt.value!=='api'&&!status?.available;
    if(!local)return;
    modelInfo.textContent=!m?'Modelo no disponible.':m.installed?(m.fits?'Modelo instalado':'Memoria insuficiente'):'Puedes descargarlo ahora o en Ajustes.';
    download.hidden=!m||m.installed;
    download.disabled=!!transfer&&transfer!==m?.id;
    if(m)download.textContent=transfer===m.id?'Cancelar descarga':'Descargar '+m.id+' · '+Math.ceil(m.bytes/1e6)+' MB';
  }
  voice.onchange=()=>{error.hidden=true;drawVoice()};
  download.onclick=()=>{const m=model();if(m&&!m.installed)onboarding.getModel?.(m.id,{status:t=>modelInfo.textContent=t})};
  field('provider').onchange=()=>{
    const preset=presets[value('provider')];
    field('endpoint').value=preset?.endpoint||'';field('model').value=preset?.model||'';
    field('key').value='';$('[data-url]').hidden=!!preset;
  };
  for(const b of all('[data-mode]'))b.onclick=()=>setMode(b.dataset.mode);
  input.oninput=()=>update(input.value);
  $('[data-example]').onclick=()=>{onboarding.cancelVoice?.();input.value=example;update(example)};
  $('[data-close-setup]').onclick=()=>{if(!busy)dialog.close()};
  back.onclick=()=>show(step-1);
  function check(service,model,key){
    if(!value(model)||!value(key))throw Error('Completa el modelo y la llave.');
    let url;
    try{url=new URL(value(service))}catch{}
    if(url?.protocol!=='https:'||url.username||url.password)throw Error('Revisa la URL HTTPS del servicio.');
  }
  go.onclick=async()=>{
    if(busy)return;
    try{
      if(step===0&&mode==='external')check('endpoint','model','key');
      if(step===1&&voice.value==='api')check('transcriptionEndpoint','transcriptionModel','transcriptionKey');
      if(step<2){show(step+1);return}
      busy=go.disabled=back.disabled=true;
      const fields=names=>Object.fromEntries(names.map(k=>[k,value(k)]));
      const ai={ownerName:value('ownerName')};
      if(mode==='external')Object.assign(ai,fields(['provider','endpoint','model','key']));
      if(voice.value==='api')Object.assign(ai,fields(['transcriptionEndpoint','transcriptionModel','transcriptionKey']));
      const prefs={assistantMode:mode,setupComplete:true,defaultPriority:value('defaultPriority'),
        defaultReminderMinutes:Number(value('defaultReminderMinutes')),customMemory:value('customMemory')};
      if(mode==='local')prefs.languageModel=value('languageModel')||'auto';
      if(voice.value)prefs.voiceMode=voice.value;
      else if(!settings().preferences.voiceMode&&!settings().ai.transcriptionKey&&status?.available)prefs.voiceMode='auto';
      await save(ai,prefs);dialog.close();
    }catch(e){error.hidden=false;error.textContent=e.message||'No se pudo guardar.'}
    finally{busy=go.disabled=back.disabled=false}
  };
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  dialog.addEventListener('close',()=>{onboarding.cancelVoice?.();for(const k of ['key','transcriptionKey'])field(k).value='';input.value='';update('')});
  const onboarding={
    practice:{mic:$('[data-mic]'),input,download:$('[data-voice-download]'),status:t=>$('[data-voice-status]').textContent=t,
      partial:t=>update(t||input.value),models:(s,t)=>{status=s;transfer=t;drawVoice()},
      progress:(id,text)=>{if(model()?.id===id)modelInfo.textContent=text}},
    open(){
      if(dialog.open)return;
      const {ai,preferences:p}=settings();
      const provider=ai.provider||'openrouter',def=presets[provider];
      field('provider').value=def?provider:'custom';
      field('endpoint').value=ai.endpoint||def?.endpoint||'';
      $('[data-url]').hidden=!!def&&value('endpoint')===def.endpoint;
      field('model').value=ai.model||def?.model||'';
      for(const k of ['key','ownerName','transcriptionKey'])field(k).value=ai[k]||'';
      field('transcriptionEndpoint').value=ai.transcriptionEndpoint||'https://api.openai.com/v1/audio/transcriptions';
      field('transcriptionModel').value=ai.transcriptionModel||'whisper-1';
      for(const k of ['defaultPriority','defaultReminderMinutes','customMemory'])field(k).value=p[k]??'';
      field('languageModel').value=p.languageModel||'auto';
      field('languageModel').onchange?.();
      voice.value=p.voiceMode||(ai.transcriptionKey?'api':'');
      setMode(p.assistantMode==='external'||(!p.assistantMode&&ai.key)?'external':'local');
      drawVoice();dialog.showModal();show(0);
    },
    close(){if(dialog.open)dialog.close()}
  };
  return onboarding;
}
