import { createPreview } from './setup-preview.js';

const example='Recuérdame revisar la balanza mañana a las 6 de la tarde';
export const previewFields='<dl class="luna-capture-fields"><div><dt>Recordatorio</dt><dd>—</dd></div><div><dt>Día</dt><dd>—</dd></div><div><dt>Hora</dt><dd>—</dd></div></dl>';

export function createOnboarding({loadModel,presets,settings,save}){
  const dialog=document.createElement('dialog');
  dialog.className='luna-onboarding';
  dialog.setAttribute('aria-labelledby','luna-setup-title');
  dialog.innerHTML=`<div class="luna-setup-card">
    <img src="icons/icon.svg" alt="" width="42" height="42">
    <h2 id="luna-setup-title">Bienvenido a Luna</h2>
    <section data-step="choose">
      <p>¿Cómo quieres usar tu asistente?</p>
      <button type="button" class="secondary setup-choice" data-next="local"><b>IA local</b><small>Sin internet ni llave.</small></button>
      <button type="button" class="secondary setup-choice" data-next="external"><b>IA externa</b><small>Con tu proveedor y llave API.</small></button>
    </section>
    <section data-step="local" hidden>
      <p>Di o escribe qué, cuándo y a qué hora.</p>
      <button type="button" class="secondary" data-example>Usar un ejemplo</button>
      <label class="setup-practice">Tu frase<textarea rows="2" maxlength="500" placeholder="Recuérdame…"></textarea></label>
      <div class="setup-voice"><button type="button" class="secondary" data-mic hidden>Dictar</button><button type="button" class="secondary" data-voice-download hidden>Descargar voz · 32 MB</button><small data-voice-status></small></div>
      <div data-preview>${previewFields}</div>
      <small class="setup-hint">Es de prueba. En el chat, tú confirmas antes de guardar.</small>
      <div class="setup-actions"><button type="button" class="secondary" data-next="choose">Atrás</button><button type="button" class="primary" data-finish>Entrar a Luna</button></div>
    </section>
    <form data-step="external" hidden>
      <label>Proveedor<select name="provider"><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="custom">Otro compatible</option></select></label>
      <label>URL del servicio<input name="endpoint" type="url" required></label>
      <label>Modelo<input name="model" required></label>
      <label>Llave API<input name="key" type="password" autocomplete="off" required></label>
      <div class="setup-actions"><button type="button" class="secondary" data-next="choose">Atrás</button><button class="primary" type="submit">Entrar a Luna</button></div>
    </form>
    <p class="form-help" data-error role="status" hidden></p>
  </div>`;
  document.body.append(dialog);
  const $=selector=>dialog.querySelector(selector);
  const input=$('textarea'), mic=$('[data-mic]'), download=$('[data-voice-download]'), voiceStatus=$('[data-voice-status]');
  const transcript=document.createElement('small');transcript.hidden=true;transcript.className='capture-transcript';
  $('[data-preview]').before(transcript);
  const update=createPreview($('[data-preview]'),{loadModel});
  const external=$('form');
  const config=external.elements;
  const error=$('[data-error]');
  let busy=false;
  function show(step){
    for(const view of dialog.querySelectorAll('[data-step]'))view.hidden=view.dataset.step!==step;
    $('#luna-setup-title').textContent=({choose:'Bienvenido a Luna',local:'Prueba con Luna',external:'Conecta tu IA'})[step];
    error.hidden=true;
    if(step!=='local')onboarding.cancelVoice?.();
    $(`[data-step="${step}"] button`)?.focus();
  }
  const preset=()=>{
    const defaults=presets[config.provider.value];
    config.endpoint.value=defaults?.endpoint||'';
    config.model.value=defaults?.model||'';
  };
  config.provider.onchange=preset;
  for(const button of dialog.querySelectorAll('[data-next]'))button.onclick=()=>show(button.dataset.next);
  input.oninput=()=>update(input.value);
  $('[data-example]').onclick=()=>{onboarding.cancelVoice?.();input.value=example;update(example);};
  async function finish(mode,values){
    if(busy)return;
    busy=true;
    error.hidden=true;
    const actions=[...dialog.querySelectorAll('button:not([data-mic])')];
    actions.forEach(button=>button.disabled=true);
    onboarding.cancelVoice?.();
    try{await save(mode,values);dialog.close();}
    catch(problem){error.textContent=problem.message||'No pude guardar la configuración.';error.hidden=false;}
    finally{busy=false;actions.forEach(button=>button.disabled=false);}
  }
  $('[data-finish]').onclick=()=>finish('local');
  external.onsubmit=event=>{
    event.preventDefault();
    const values=Object.fromEntries([...new FormData(external)].map(([key,value])=>[key,value.trim()]));
    if(!values.key||!values.model){error.textContent='Escribe el modelo y la llave API.';error.hidden=false;return;}
    finish('external',values);
  };
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{onboarding.cancelVoice?.();config.key.value='';input.value='';update('');});
  const onboarding={
    practice:{mic,input,download,status:text=>{voiceStatus.textContent=text;},partial:text=>{
      transcript.hidden=!text;transcript.textContent=text?`Borrador de voz: ${text}`:'';update(text||input.value);
    }},
    open(){
      if(dialog.open)return;
      const ai=settings();
      config.provider.value=ai.provider||'openrouter';
      if(!config.provider.value)config.provider.value='custom';
      preset();
      config.endpoint.value=ai.endpoint||config.endpoint.value;
      config.model.value=ai.model||config.model.value;
      config.key.value=ai.key||'';
      dialog.showModal();
      show('choose');
    },
    close(){if(dialog.open)dialog.close();}
  };
  return onboarding;
}
