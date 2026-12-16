import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPrompt,decode,proposal,recommend,models} from '../src/language.js';
import {setupLanguage} from '../src/language-ui.js';

const message={role:'user',content:'Mañana a las 7 junta con Ana',createdAt:'2098-12-14T16:00:00Z',timeZone:'America/Mexico_City'};
const result=(patch={})=>JSON.stringify({accion:'crear',titulo:'junta',dia:'mañana',hora:'a las 7',persona:'Ana',respuesta:'',...patch});
const status={available:true,totalMiB:4000,models:models.map(m=>({id:m.id,fits:true,installed:true}))};

test('automático considera RAM, pesos y tiempos correctos',()=>{
  assert.equal(recommend(status).id,'350M');
  assert.equal(recommend({...status,totalMiB:2500}).id,'230M');
  assert.equal(recommend(status,{'230M':{ok:true,ms:3000},'350M':{ok:false,ms:50},'1.2B-Instruct':{ok:true,ms:6000}}).id,'230M');
  assert.equal(recommend({...status,models:status.models.map(m=>({...m,fits:false}))}),undefined);
});
test('el contexto local usa fecha y hora locales y excluye mensajes externos y futuros',()=>{
  const prompt=buildPrompt(message,[{content:'privado externo'}, {content:'anterior',localOnly:true},message,{localOnly:true,content:'futuro'}]);
  assert.match(prompt,/2098/);assert.match(prompt,/10:00/);assert.match(prompt,/anterior/);
  assert.doesNotMatch(prompt,/privado externo|futuro/);
});
test('la salida generada no autoriza acciones directas ni inventa campos',()=>{
  assert.throws(()=>decode(result({id:'extra'})));
  assert.throws(()=>decode(result({accion:'guardar'})));
  const plan=proposal(result({hora:'19:00',persona:'An',titulo:'cena'}),{message});
  assert.equal(plan.args.time,undefined);
  assert.equal(plan.args.personName,undefined);
  assert.equal(plan.args.title,undefined);
  assert.equal(plan.args.aclarar,'time');
  assert.deepEqual(plan.times,['07:00','19:00']);
  assert.equal(proposal(result(),{message:{...message,content:'No me agendes la junta mañana'}}).kind,'reply');
});
test('contactos, consultas y borradores de nota se resuelven con datos de la agenda',()=>{
  const plan=proposal(result({accion:'persona'}),{message:{...message,content:'Teléfono de Ana'},people:[{name:'Ana',phone:'123'}]});
  assert.match(plan.text,/123/);
  assert.equal(proposal(result({accion:'consultar'}),{message,people:[{name:'Ana',id:'a'}]}).args.personId,'a');
  assert.equal(proposal(result({accion:'nota'}),{message}).kind,'note-draft');
});

test('puente Android simulado: prueba de velocidad y cancelación ignoran una respuesta tardía',async t=>{
  const el=()=>({options:[],append(...nodes){this.options.push(...nodes)},setAttribute(){},before(n){this.stop=n},prepend(n){this.panel=n}});
  const chat=el(),form=el(),wizard={querySelector:()=>el()},data=new Map();
  const native={status:async()=>status,addListener(){},generate:async()=>({text:result({titulo:'comprar pan',hora:'17:00',persona:''}),elapsedMs:1150})};
  const globals={Option:class {constructor(label,value){this.value=value}},Capacitor:{getPlatform:()=>'android',Plugins:{LocalLanguage:native}},
    localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},document:{createElement:el,getElementById:()=>chat,addEventListener(){}}};
  for(const [k,v] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,value:v});
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k]});
  }
  const ui=setupLanguage({form,wizard,state:{preferences:{assistantMode:'local'},chat:[message]},changed(){},isRecording:()=>false});
  await ui.refresh();assert.match(ui.name(),/350M/);
  await form.panel.options[3].onclick();
  assert.equal(JSON.parse(data.get('luna.language.scores.v1'))['350M'].ok,true);
  let finish,started;
  const ready=new Promise(resolve=>{started=resolve});
  native.generate=()=>new Promise(resolve=>{finish=resolve;started()});
  native.cancel=async()=>finish({text:result()});
  const response=ui.interpret({message});
  await ready;
  assert.equal(chat.stop.hidden,false);
  chat.stop.onclick();
  assert.match((await response).text,/cancelada/);
  assert.equal(ui.busy(),false);
});
