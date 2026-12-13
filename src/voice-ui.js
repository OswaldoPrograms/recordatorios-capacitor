import { audioFilename, MODES, recommendedModel, selectVoiceModel, speechScore, transcribeRecording } from './voice.js';

const LIST = [
  ['tiny','Whisper Tiny',32152673,'Menor consumo'],
  ['base','Whisper Base',59707625,'Opción para empezar'],
  ['small','Whisper Small',190085487,'Más preciso, mayor consumo']
];
const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const button = (label,action) => Object.assign(el('button',label),{type:'button',className:'secondary',onclick:action});
const mb = bytes => (bytes/1e6).toLocaleString('es-MX',{maximumFractionDigits:1})+' MB';

export function setupVoiceUi({form, mic, input, storage, preferences, apiSettings, permitMic, icon, toast}){
  const cap=globalThis.Capacitor;
  const android=cap?.getPlatform?.()==='android';
  const native=android ? cap.Plugins?.LocalVoice : null;
  let measurements={}, status, transfer=null, testing=false, stopTest=false, session=null;
  const rows=new Map();
  const panel=el('section','');
  panel.className='voice-local';
  const label=el('label','Modo de transcripción');
  const modes=el('select','');
  for(const [id,name] of Object.entries(MODES)){
    const option=el('option',name);option.value=id;modes.append(option);
  }
  label.append(modes);
  const help=el('p',native ? 'En modo local el audio no sale del teléfono. Descarga primero un modelo.' : 'La transcripción local está disponible en la APK de Android.');
  const message=el('p','');message.setAttribute('role','status');
  const benchmark=button('Probar rendimiento',runBenchmark);
  const models=el('div','');models.className='voice-models';
  panel.append(label,help,models,benchmark,message);
  form.prepend(panel);
  for(const [id,title,size,hint] of LIST){
    const row=el('div','');row.className='voice-model';
    const info=el('div','');const state=el('small','');const perf=el('small','');
    info.append(el('strong',title),el('small',mb(size)+' · '+hint),state,perf);
    const control=button('Descargar',()=>manageModel(id));
    const progress=el('progress','');progress.max=size;progress.value=0;
    progress.setAttribute('aria-label','Descarga de '+title);progress.hidden=true;
    row.append(info,control,progress);models.append(row);
    rows.set(id,{state,perf,control,progress});
  }
  function currentMode(){
    const mode=preferences().voiceMode;
    return android && Object.hasOwn(MODES,mode) ? mode : 'api';
  }
  function draw(){
    modes.value=currentMode();
    modes.disabled=!android;
    for(const option of modes.options)option.disabled=option.value!=='api' && !status?.available;
    models.hidden=benchmark.hidden=!status?.available;
    if(android && status?.available===false)help.textContent='El motor local no está disponible. Puedes elegir API.';
    benchmark.disabled=!testing && (!!session || !!transfer || !status?.models.some(m=>m.installed && m.fits));
    benchmark.textContent=testing?'Cancelar prueba':'Probar rendimiento';
    for(const model of status?.models || []){
      const {state,perf,control,progress}=rows.get(model.id);
      const downloading=transfer===model.id;
      state.textContent=downloading ? 'Descargando…' : model.installed ? (model.fits?'Instalado':'Instalado · Memoria insuficiente ahora') : '';
      const m=measurements[model.id];
      perf.textContent=m && model.installed ? `${(m.elapsedMs/1000).toFixed(1)} s · ${m.detailsCorrect?'Datos clave correctos':'Revisar precisión'}` : '';
      control.textContent=downloading?'Cancelar':model.installed?'Eliminar':'Descargar';
      control.disabled=testing || (!!transfer && !downloading) || (!!session && model.installed);
      progress.hidden=!downloading;
      if(!downloading)progress.value=0;
    }
  }
  async function refresh(){
    if(native){
      try { status=await native.status(); }
      catch { status={available:false,models:[]}; }
    }else status={available:false,models:[]};
    draw();
  }
  async function manageModel(id){
    if(transfer===id){await native.cancelDownload();return;}
    if(transfer || testing)return;
    const model=status?.models.find(m=>m.id===id);
    if(!model)return;
    message.textContent='';
    if(model.installed){
      if(!confirm('¿Eliminar este modelo del dispositivo? Podrás descargarlo otra vez.'))return;
      try { await native.remove({model:id}); }
      catch(error){message.textContent=error.message;}
      finally {await refresh();}
      return;
    }
    if(!confirm('¿Descargar '+mb(model.bytes)+'? Después podrás transcribir sin internet.'))return;
    transfer=id;draw();
    try {await native.download({model:id});message.textContent='Modelo disponible sin conexión.';}
    catch(error){message.textContent=error.message || 'No se pudo descargar.';}
    finally {transfer=null;await refresh();}
  }
  async function runBenchmark(){
    if(testing){stopTest=true;await native.cancel();return;}
    if(session || transfer)return;
    await refresh();
    if(testing || session || transfer)return;
    const candidates=status?.models.filter(m=>m.installed && m.fits) || [];
    if(!candidates.length)return;
    testing=true;stopTest=false;draw();
    const next={};
    for(const model of candidates){
      if(stopTest)break;
      message.textContent='Probando '+MODES[model.id]+'…';
      try {
        const result=await native.benchmark({model:model.id});
        if(!stopTest)next[model.id]={
          ...speechScore(result.text), elapsedMs:result.elapsedMs,
          ratio:Math.max(1,result.elapsedMs)/result.audioMs
        };
      } catch { /* Skip models unavailable under current memory pressure. */ }
    }
    if(Object.keys(next).length){
      measurements=next;
      try {await storage.saveSetting('voiceBenchmarks',next);} catch { /* keep session result */ }
    }
    const recommended=recommendedModel(candidates,next);
    message.textContent=stopTest?'Prueba cancelada.':
      next[recommended]?'Recomendado en este teléfono: '+MODES[recommended]+'.':
      'No se completó la prueba. Cierra otras apps e inténtalo de nuevo.';
    testing=false;await refresh();
  }

  const setMic=(glyph,title,recording=false)=>{
    mic.innerHTML=icon(glyph,recording?'fill':'');mic.title=title;
    mic.setAttribute('aria-label',title);mic.classList.toggle('recording',recording);
  };
  const cleanup=job=>{
    clearTimeout(job.timer);
    job.stream?.getTracks().forEach(track=>track.stop());
    if(session===job){session=null;setMic('microphone','Dictar mensaje');draw();}
  };
  async function sendApi(blob,signal){
    const {key,endpoint,model}=apiSettings();
    if(!key || !endpoint || !model)throw Error('Configura la transcripción mediante API en Ajustes.');
    const data=new FormData();
    data.append('file',blob,audioFilename(blob.type));
    data.append('model',model);
    data.append('language','es');
    const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key},body:data,signal});
    const json=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(json.error?.message || 'No se pudo transcribir el audio (HTTP '+response.status+').');
    return json.text || json.transcript || '';
  }
  async function finish(job){
    clearTimeout(job.timer);
    job.stream.getTracks().forEach(track=>track.stop());
    if(job.controller.signal.aborted){cleanup(job);return;}
    job.phase='transcribe';
    setMic('x-circle','Cancelar transcripción');
    try {
      const blob=new Blob(job.chunks,{type:job.recorder.mimeType || job.chunks[0]?.type || 'audio/webm'});
      job.chunks.length=0;
      if(!blob.size)throw Error('No se grabó audio.');
      const signal=job.controller.signal;
      const text=await transcribeRecording({
        mode:job.mode,blob,signal,remote:sendApi,
        local:async (blob,signal,encode)=>{
          await refresh();signal.throwIfAborted();
          const model=selectVoiceModel(job.mode,status,measurements);
          const pcm=await encode(blob);signal.throwIfAborted();
          job.nativeRunning=true;
          try {return (await native.transcribe({model,pcm})).text;}
          finally {job.nativeRunning=false;}
        },
        authorize:error=>{
          const {key,endpoint,model}=apiSettings();
          return !!(navigator.onLine && key && endpoint && model &&
            confirm((error.message || 'Falló la transcripción local.')+' ¿Enviar solo esta grabación a la API configurada?'));
        }
      });
      signal.throwIfAborted();
      if(!text?.trim())throw Error('No se reconoció voz.');
      input.value=[input.value.trimEnd(),text.trim()].filter(Boolean).join(' ');
      if(input.getClientRects().length)input.focus();
    }catch(error){if(!job.controller.signal.aborted)toast(error.message || 'No se pudo transcribir el audio.');}
    finally{cleanup(job);}
  }
  function cancel(job){
    job.controller.abort();
    if(job.recorder?.state==='recording')job.recorder.stop();
    if(job.nativeRunning)native.cancel().catch(()=>{});
    // Keep the job occupied until the native worker exits; it owns the model memory.
    if(job.phase==='transcribe'){setMic('x-circle','Cancelando la transcripción…');return;}
    cleanup(job);
  }
  mic.onclick=async()=>{
    if(session?.phase==='recording'){session.phase='stopping';session.recorder.stop();return;}
    if(session){cancel(session);return;}
    if(testing){toast('Cancela la prueba de rendimiento antes de dictar.');return;}
    const job=session={controller:new AbortController(),chunks:[],phase:'permission',mode:currentMode()};
    draw();
    try{
      await permitMic();
      if(job.controller.signal.aborted)return;
      if(!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder)throw Error('Este dispositivo no ofrece acceso al micrófono.');
      job.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
      if(job.controller.signal.aborted){cleanup(job);return;}
      const options=MediaRecorder.isTypeSupported?.('audio/webm;codecs=opus')?{mimeType:'audio/webm;codecs=opus'}:undefined;
      const recorder=job.recorder=new MediaRecorder(job.stream,options);
      recorder.ondataavailable=event=>{if(event.data.size && !job.controller.signal.aborted)job.chunks.push(event.data);};
      recorder.onstop=()=>finish(job);
      recorder.onerror=()=>{cancel(job);toast('No se pudo grabar el audio.');};
      recorder.start();job.phase='recording';setMic('stop','Terminar grabación',true);
      if(job.mode!=='api')job.timer=setTimeout(()=>{
        if(recorder.state==='recording'){job.phase='stopping';recorder.stop();}
      },40000);
    }catch(error){if(!job.controller.signal.aborted)toast(error.message || 'No fue posible acceder al micrófono.');cleanup(job);}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden && session)cancel(session);});
  if(native)Promise.resolve(native.addListener('modelProgress',({id,received})=>{
    if(transfer!==id || !rows.has(id))return;
    const {progress,state}=rows.get(id);
    progress.value=received;
    state.textContent=`Descargando · ${Math.floor(received*100/progress.max)} %`;
  })).catch(()=>{});
  modes.onchange=async()=>{
    const prefs=preferences();
    prefs.voiceMode=modes.value;
    try {await storage.saveSetting('preferences',{...prefs});}
    catch {message.textContent='No se pudo recordar el modo seleccionado.';}
  };
  draw();
  return {
    refresh, draw,
    restoreBenchmarks(saved){measurements=saved || {};draw();},
    cancel(){if(session)cancel(session);}
  };
}
