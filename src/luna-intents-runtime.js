export const LABELS = ['crear', 'reagendar', 'consultar', 'buscar_nota', 'no_actuar'];
export const INPUT = 768;
export const HIDDEN = 24;

const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const words = text => normalize(text).match(/[a-z0-9]+/g) || [];
export const normalizedText = text => words(text).join(' ');
const WRITE_CUES = [
  /^(?:(?:luna|oye|porfa|por favor|me|puedes|podrias|quiero que|necesito que|hay que) )*(?:recuerda(?:me)?|recuerdes|re cuerda me|acuerda(?:me)?|agend(?:a|ame|as|es|ar)|apunt(?:a|ame|es)|anot(?:a|ame|as|es)|avis(?:a|ame)|cre(?:a|ame)|haz|pon(?:me|es)?|program(?:a|ame)|agreg(?:a|ame)|anad(?:e|eme)|registra|calendariza)\b|^(?:quiero|necesito) (?:agendar|crear|programar|anotar)\b/,
  /^(?:(?:luna|oye|porfa|por favor|me|puedes|podrias|quiero que|necesito que) )*(?:reagend(?:a|alo|ame)|re agenda|reprogram(?:a|alo|ame|ar)|muev(?:e|elo|eme)|cambi(?:a|alo|ame|as)|pas(?:a|alo|ame)|pospon(?:me|lo)?|aplaz(?:a|alo)|retras(?:a|alo)|recorre|atrasa|dejalo)\b|^(?:quiero|necesito|hay que) (?:posponer|cambiar|reagendar|mover|reprogramar|recorrer)\b/
];
const WRITE_RISK = /\b(?:no|nunca|tampoco|ni|si|quiza|tal vez|a lo mejor|mejor dicho)\b/;

function hash(text) {
  let out = 2166136261;
  for (let i=0;i<text.length;i++) out = Math.imul(out ^ text.charCodeAt(i),16777619);
  return (out >>> 0) % INPUT;
}

export function features(text) {
  const tokens = words(text).slice(0,96);
  const values = new Map();
  function add(feature,weight) {
    const index = hash(feature);
    values.set(index,(values.get(index)||0)+weight);
  }
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i], marked='^'+t+'$';
    add('w:'+t,1);
    if(i+1<tokens.length) add('b:'+t+' '+tokens[i+1],.7);
    for(let j=0;j+3<=marked.length;j++) add('c:'+marked.slice(j,j+3),.28);
  }
  const scale = Math.sqrt([...values.values()].reduce((sum,v)=>sum+v*v,0)) || 1;
  return [...values].map(([i,v])=>[i,v/scale]);
}

export function forward(net,x){
  const h=new Float32Array(HIDDEN), p=new Float32Array(LABELS.length);
  for(let j=0;j<HIDDEN;j++){
    let sum=net.b[j];
    for(const [i,v] of x)sum+=net.w[i*HIDDEN+j]*v;
    h[j]=Math.tanh(sum);
  }
  for(let k=0;k<p.length;k++){
    let sum=net.c[k];
    for(let j=0;j<HIDDEN;j++)sum+=net.v[j*p.length+k]*h[j];
    p[k]=sum;
  }
  const max=Math.max(...p);
  let sum=0;
  for(let k=0;k<p.length;k++)sum+=(p[k]=Math.exp(p[k]-max));
  for(let k=0;k<p.length;k++)p[k]/=sum;
  return {h,p};
}

export function classify(net,text,x=features(text)){
  const {p}=forward(net,x);
  const [first,second]=[...p.keys()].sort((a,b)=>p[b]-p[a]);
  const write=WRITE_CUES[first];
  const phrase=normalizedText(text);
  const blocked=write && (WRITE_RISK.test(phrase) || !write.test(phrase) || /^[\s]*["'“‘«]/u.test(text));
  const action=!x.length || p[first]<net.threshold || p[first]-p[second]<net.margin || blocked
    ? 'aclarar' : LABELS[first];
  return {intent:action,top:LABELS[first],score:Number(p[first].toFixed(3))};
}

export function unpack(buffer){
  const net={w:new Float32Array(INPUT*HIDDEN),b:new Float32Array(HIDDEN),v:new Float32Array(HIDDEN*LABELS.length),c:new Float32Array(LABELS.length)};
  const view=new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength);
  if(buffer.length!==8+(net.w.length+net.b.length+net.v.length+net.c.length+2)*4 || String.fromCharCode(...buffer.subarray(0,8))!=='LUNAINT1')throw Error('Formato de modelo inválido.');
  let pos=8;
  function read(){const value=view.getFloat32(pos,true);pos+=4;if(!Number.isFinite(value))throw Error('Peso inválido.');return value;}
  for(const arr of [net.w,net.b,net.v,net.c])for(let i=0;i<arr.length;i++)arr[i]=read();
  net.threshold=read();net.margin=read();
  if(net.threshold<=0 || net.threshold>1 || net.margin<0 || net.margin>1)throw Error('Umbral inválido.');
  return net;
}
