export const MODES = Object.freeze({
  auto: 'Automático', tiny: 'Ligero · Tiny', base: 'Equilibrado · Base',
  small: 'Alta precisión · Small', api: 'API'
});

const priorities = ['small', 'base', 'tiny'];
const expected = 'recuerda llamar a maría el lunes a las tres';
const words = text => text.toLowerCase().replace(/\b3\b/g,'tres').normalize('NFD')
  .replace(/\p{M}/gu,'').match(/[a-z0-9]+/g) || [];

export function speechScore(text) {
  const target = words(expected), got = words(text);
  let row = target.map((_,index)=>index+1);
  row.unshift(0);
  for (let g=0;g<got.length;g++) {
    const next = [g+1];
    for (let i=0;i<target.length;i++) next.push(Math.min(
      row[i+1]+1, next[i]+1, row[i]+Number(target[i]!==got[g])
    ));
    row=next;
  }
  return {
    errorRate: row.at(-1)/target.length,
    detailsCorrect: ['maria','lunes','tres'].every(word=>got.includes(word))
  };
}

export function recommendedModel(models, measurements = {}) {
  const usable = models.filter(model=>model.installed && model.fits);
  const tried = usable.filter(model=>measurements[model.id]?.ratio > 0);
  const acceptable = model => {
    const m = measurements[model.id];
    return m.detailsCorrect && m.errorRate<=0.29 && m.ratio<=2;
  };
  for (const id of priorities) if(tried.some(model=>model.id===id && acceptable(model))) return id;
  if(tried.length) return tried.sort((a,b)=>{
    const x=measurements[a.id],y=measurements[b.id];
    return Number(y.detailsCorrect)-Number(x.detailsCorrect) || x.errorRate-y.errorRate || x.ratio-y.ratio;
  })[0].id;
  return ['base','tiny','small'].find(id=>usable.some(model=>model.id===id)) || null;
}

export function selectVoiceModel(mode, status, measurements) {
  if(mode==='api') return null;
  if(!status?.available) throw Error('La transcripción local requiere un Android compatible.');
  const id=mode==='auto' ? recommendedModel(status.models,measurements) : mode;
  const model=status.models.find(model=>model.id===id);
  if(!model?.installed){
    if(mode==='auto' && status.models.some(model=>model.installed))throw Error('No hay suficiente memoria libre para los modelos instalados. Prueba Ligero.');
    throw Error('Descarga un modelo de voz en Ajustes.');
  }
  if(!model.fits) throw Error('No hay suficiente memoria libre para este modelo. Prueba Ligero.');
  return id;
}

export function decodeToPcm(samples) {
  const pcm = new Uint8Array(samples.length * 2);
  const view = new DataView(pcm.buffer);
  for(let i=0;i<samples.length;i++){
    const value = Math.max(-1,Math.min(1,samples[i]));
    view.setInt16(i*2,Math.round(value<0 ? value*32768 : value*32767),true);
  }
  return pcm;
}

export function pcmBase64(data){
  if(typeof data.toBase64==='function')return data.toBase64();
  const chunks=[];
  for(let i=0;i<data.length;i+=8192)chunks.push(String.fromCharCode(...data.subarray(i,i+8192)));
  return btoa(chunks.join(''));
}

export function previewPcm(samples,sampleRate){
  if(!Number.isFinite(sampleRate)||sampleRate<8000||samples.length<sampleRate*2 || !samples.some(value=>Math.abs(value)>.01))return null;
  const step=sampleRate/16000;
  const mono=new Float32Array(Math.floor(samples.length/step));
  for(let i=0;i<mono.length;i++){
    const first=Math.floor(i*step), end=Math.max(first+1,Math.floor((i+1)*step));
    let total=0;
    for(let j=first;j<end;j++)total+=samples[j];
    mono[i]=total/(end-first);
  }
  return pcmBase64(decodeToPcm(mono));
}

export async function encodeRecording(blob) {
  const AudioContext = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!AudioContext) throw Error('Este dispositivo no puede preparar el audio local.');
  const context = new AudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  if(decoded.length > 45*16000 || decoded.length < 1600 || decoded.sampleRate!==16000)
    throw Error('El audio debe durar entre 0.1 y 45 segundos.');
  let samples = decoded.getChannelData(0);
  if(decoded.numberOfChannels>1){
    samples = new Float32Array(decoded.length);
    for(let i=0;i<decoded.numberOfChannels;i++){
      const channel=decoded.getChannelData(i);
      for(let n=0;n<samples.length;n++) samples[n]+=channel[n]/decoded.numberOfChannels;
    }
  }
  if(!samples.some(value=>Math.abs(value)>.006)) throw Error('No se detectó voz en la grabación.');
  return pcmBase64(decodeToPcm(samples));
}

export async function transcribeRecording({mode, blob, local, remote, authorize, signal, encode=encodeRecording}){
  const active = () => signal?.throwIfAborted();
  active();
  if(mode==='api') return remote(blob,signal);
  let text;
  try {
    text = await local(blob,signal,encode);
    active();
    if(!text?.trim()) throw Error('No se reconoció voz.');
    return text;
  } catch(error) {
    active();
    if(!remote || !await authorize(error) || signal?.aborted) throw error;
    return remote(blob,signal);
  }
}

export function audioFilename(type='') {
  if(type.includes('mp4'))return 'mensaje.m4a';
  if(type.includes('ogg'))return 'mensaje.ogg';
  if(type.includes('wav'))return 'mensaje.wav';
  return 'mensaje.webm';
}
