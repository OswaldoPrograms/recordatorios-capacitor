import { audioFilename, MODES, previewPcm, recommendedModel, selectVoiceModel, speechScore, transcribeRecording } from './voice.js';

const LIST = [
  ['tiny','Whisper Tiny',32152673,'Menor consumo'],
  ['base','Whisper Base',59707625,'Opción para empezar'],
  ['small','Whisper Small',190085487,'Más preciso, mayor consumo']
];
const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const button = (label,action) => Object.assign(el('button',label),{type:'button',className:'secondary',onclick:action});
const mb = bytes => (bytes/1e6).toLocaleString('es-MX',{maximumFractionDigits:1})+' MB';

export function setupVoiceUi({languageBusy=()=>false,form, mic, input, storage, preferences, saveMode, apiSettings, permitMic, icon, toast, practice, partial=()=>{}}){
  const cap=globalThis.Capacitor;
  const android=cap?.getPlatform?.()==='android';
  const native=android ? cap.Plugins?.LocalVoice : null;
  const chat={mic,input,partial};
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
  const help=el('p',native ? 'El dictado local funciona sin conexión.' : 'La transcripción local está disponible en la APK de Android.');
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
    practice?.models?.(status,transfer);
    modes.value=currentMode();
    modes.disabled=!android;
    if(practice){
      const ready=status?.models?.some(model=>model.installed&&model.fits);
      practice.mic.hidden=!ready;
      const light=status?.models?.find(model=>model.id==='tiny');
      const downloading=transfer==='tiny';
      practice.download.hidden=!downloading&&(!status?.available||ready||!light||light.installed);
      practice.download.disabled=(!!transfer&&!downloading)||testing;
      practice.download.textContent=downloading?'Cancelar descarga':'Descargar voz · 32 MB';
      if(session?.target!==practice&&!downloading)practice.status(!ready&&light?.installed?'No hay suficiente memoria libre para dictar ahora.':'');
    }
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
  async function manageModel(id,target){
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
    let result;
    try {await native.download({model:id});result='Voz lista sin conexión.';}
    catch(error){result=error.message || 'No se pudo descargar.';}
    finally {transfer=null;await refresh();message.textContent=result;target?.status(result);}
  }
  async function runBenchmark(){
    if(testing){stopTest=true;await native.cancel();return;}
    if(languageBusy())return toast('Termina la consulta local primero.');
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

  const setMic=(target,glyph,title,recording=false)=>{
    const button=target.mic;
    if(target===chat)button.innerHTML=icon(glyph,recording?'fill':'');
    else button.textContent=glyph==='microphone'?'Dictar':glyph==='stop'?'Terminar':'Cancelar';
    button.title=title;button.setAttribute('aria-label',title);button.classList.toggle('recording',recording);
  };
  function stopPreview(job){
    clearInterval(job.previewTimer);
    job.audioContext?.close().catch(()=>{});
    job.audioContext=null;
  }
  async function startPreview(job){
    const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Context||!globalThis.AudioWorkletNode||job.mode==='api')return;
    try{
      await refresh();
      if(job.phase!=='recording'||job.controller.signal.aborted)return;
      const model=selectVoiceModel(job.mode,status,measurements);
      const context=job.audioContext=new Context();
      await context.audioWorklet.addModule(new URL('./voice-tap.js',import.meta.url));
      if(job.phase!=='recording'||job.controller.signal.aborted)return;
      await context.resume();
      if(job.phase!=='recording'||job.controller.signal.aborted)return;
      const node=new AudioWorkletNode(context,'luna-voice-tap',{outputChannelCount:[1]});
      const source=context.createMediaStreamSource(job.stream);source.connect(node).connect(context.destination);
      // Keep a short, cumulative preview. The final pass still uses the entire recording.
      const samples=new Float32Array(context.sampleRate*10);
      let length=0,previous=0,attempts=0;
      node.port.onmessage=({data})=>{
        const room=Math.min(samples.length-length,data.length);
        if(room>0){samples.set(data.subarray(0,room),length);length+=room;}
      };
      job.previewTimer=setInterval(()=>{
        if(job.phase!=='recording'||job.nativeRunning||attempts>=3||length-previous<context.sampleRate*2)return;
        previous=length;
        const pcm=previewPcm(samples.subarray(0,length),context.sampleRate);
        if(!pcm)return;
        attempts++;
        // One inference at a time. Stop waits for this pass before asking for the final result.
        job.nativeRunning=true;
        job.previewJob=Promise.resolve().then(()=>{
          job.controller.signal.throwIfAborted();
          return native.transcribe({model,pcm});
        }).then(result=>{
          const text=result.text?.trim();
          if(job.phase==='recording'&&!job.controller.signal.aborted&&text)job.target.partial?.(text);
        }).catch(()=>{}).finally(()=>{job.nativeRunning=false;});
      },2600);
    }catch{stopPreview(job);}
  }
  const cleanup=job=>{
    clearTimeout(job.timer);
    stopPreview(job);
    job.stream?.getTracks().forEach(track=>track.stop());
    if(session===job){session=null;setMic(job.target,'microphone','Dictar mensaje');job.target.status?.('');job.target.partial?.('');draw();}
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
    stopPreview(job);
    job.stream?.getTracks().forEach(track=>track.stop());
    if(job.controller.signal.aborted){await job.previewJob;cleanup(job);return;}
    job.phase='transcribe';
    setMic(job.target,'x-circle','Cancelar transcripción');
    job.target.status?.('Revisando lo que dijiste…');
    try {
      await job.previewJob;
      job.controller.signal.throwIfAborted();
      const blob=new Blob(job.chunks,{type:job.recorder.mimeType || job.chunks[0]?.type || 'audio/webm'});
      job.chunks.length=0;
      if(!blob.size)throw Error('No se grabó audio.');
      const signal=job.controller.signal;
      const text=await transcribeRecording({
        mode:job.mode,blob,signal,remote:job.target===practice?null:sendApi,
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
      const field=job.target.input;
      field.value=[field.value.trimEnd(),text.trim()].filter(Boolean).join(' ');
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }catch(error){if(!job.controller.signal.aborted){
      const message=error.message||'No se pudo transcribir el audio.';
      cleanup(job);
      if(job.target.status)job.target.status(message);else toast(message);
    }}finally{cleanup(job);}
  }
  function cancel(job){
    job.controller.abort();
    if(job.recorder?.state==='recording')job.recorder.stop();
    if(job.nativeRunning)native.cancel().catch(()=>{});
    // Keep the job occupied until the native worker exits; it owns the model memory.
    stopPreview(job);
    if(job.phase==='transcribe'||job.previewJob&&job.nativeRunning){
      setMic(job.target,'x-circle','Cancelando la transcripción…');
      if(job.phase!=='transcribe')job.previewJob.finally(()=>cleanup(job));
      return;
    }
    cleanup(job);
  }
  async function toggle(target){
    if(session?.phase==='recording'&&session.target===target){session.phase='stopping';session.recorder.stop();return;}
    if(session){cancel(session);return;}
    if(languageBusy())return toast('Termina la consulta local primero.');
    if(testing){toast('Cancela la prueba de rendimiento antes de dictar.');return;}
    const mode=target===practice?'auto':currentMode();
    const job=session={controller:new AbortController(),chunks:[],phase:'permission',mode,target};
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
      recorder.start();job.phase='recording';setMic(target,'stop','Terminar grabación',true);
      target.status?.('Escuchando…');
      startPreview(job);
      if(job.mode!=='api')job.timer=setTimeout(()=>{
        if(recorder.state==='recording'){job.phase='stopping';recorder.stop();}
      },40000);
    }catch(error){
      const active=!job.controller.signal.aborted;
      cleanup(job);
      if(active){
        const message=error.message || 'No fue posible acceder al micrófono.';
        if(target.status)target.status(message);else toast(message);
      }
    }
  }
  mic.onclick=()=>toggle(chat);
  if(practice){practice.mic.onclick=()=>toggle(practice);practice.download.onclick=()=>manageModel('tiny',practice);}
  document.addEventListener('visibilitychange',()=>{if(document.hidden && session)cancel(session);});
  if(native)Promise.resolve(native.addListener('modelProgress',({id,received})=>{
    if(transfer!==id || !rows.has(id))return;
    const {progress,state}=rows.get(id);
    progress.value=received;
    state.textContent=`Descargando · ${Math.floor(received*100/progress.max)} %`;
    if(practice&&id==='tiny')practice.status(state.textContent);
    practice?.progress?.(id,state.textContent);
  })).catch(()=>{});
  modes.onchange=async()=>{
    try {await saveMode(modes.value);}
    catch {message.textContent='No se pudo guardar el modo.';}
    finally{draw()}
  };
  draw();
  return {
    refresh, draw, manageModel, busy:()=>!!session||testing,
    restoreBenchmarks(saved){measurements=saved || {};draw();},
    cancel(target){if(session&&(!target||session.target===target))cancel(session);}
  };
}
