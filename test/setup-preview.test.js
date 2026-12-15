import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPreview, previewReminder, shouldOfferSetup, useExternalAssistant } from '../src/setup-preview.js';
import { unpack } from '../src/luna-intents-runtime.js';
import { previewPcm } from '../src/voice.js';

const model=unpack(readFileSync(new URL('../src/luna-intents.bin',import.meta.url)));
const reference=new Date(2098,11,14,10);
const empty={preferences:{},ai:{},tasks:[],notes:[],people:[],chat:[]};

test('solo ofrece la bienvenida al empezar y no reemplaza una configuración anterior',()=>{
  assert.equal(shouldOfferSetup(empty),true);
  assert.equal(shouldOfferSetup({...empty,preferences:{setupComplete:true}}),false);
  assert.equal(shouldOfferSetup({...empty,ai:{endpoint:'https://example.test'}}),false);
  assert.equal(shouldOfferSetup({...empty,tasks:[{}]}),false);
  assert.equal(useExternalAssistant({assistantMode:'local'},{key:'test'}),false);
  assert.equal(useExternalAssistant({assistantMode:'external'},{key:'test'}),true);
  assert.equal(useExternalAssistant({},{key:'test'}),true);
});

test('la práctica llena solamente los datos que reconoce la ruta real de Luna',()=>{
  assert.deepEqual(previewReminder(model,'Recuérdame revisar la balanza mañana a las 6 de la tarde',reference),['revisar la balanza','mañana','18:00']);
  assert.deepEqual(previewReminder(model,'Recuérdame revisar la balanza mañana a las 8',reference),['revisar la balanza','mañana','']);
  assert.equal(previewReminder(model,'No me agendes revisar la balanza mañana',reference),null);
  assert.equal(previewReminder(model,'¿Qué tengo mañana?',reference),null);
});

test('un adelanto lento no vuelve a mostrar campos si se borró la frase',async()=>{
  const fields=[0,1,2].map(()=>({classList:{toggle(){}}}));
  const root={querySelectorAll(){return fields;}};
  let resolve;
  const update=createPreview(root,{loadModel:()=>new Promise(r=>{resolve=r;}),hideEmpty:true});
  const pending=update('Recuérdame revisar la balanza mañana a las 8',reference);
  await update('');
  resolve(model);
  await pending;
  assert.deepEqual(fields.map(field=>field.textContent),['—','—','—']);
  assert.equal(root.hidden,true);
});

test('el audio de adelanto descarta silencio y prepara PCM a 16 kHz',()=>{
  assert.equal(previewPcm(new Float32Array(48000*2),48000),null);
  assert.equal(previewPcm(new Float32Array(48000).fill(.25),48000),null);
  const pcm=Buffer.from(previewPcm(new Float32Array(44100*2).fill(.25),44100),'base64');
  assert.equal(pcm.length,16000*2*2);
  assert.equal(pcm.readInt16LE(0),8192);
});
