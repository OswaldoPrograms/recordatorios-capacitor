import test from 'node:test';
import assert from 'node:assert/strict';
import { audioFilename, decodeToPcm, recommendedModel, selectVoiceModel, speechScore, transcribeRecording } from '../src/voice.js';

const items = ['tiny','base','small'].map(id=>({id,installed:true,fits:true}));
const status = {available:true,models:items};
const match = speechScore('Recuerda llamar a María el lunes a las 3.');
const timing = (ratio,score=match) => ({ratio,...score});

test('la prueba en español acepta números y distingue pérdida de datos importantes',()=>{
  assert.deepEqual(match,{detailsCorrect:true,errorRate:0});
  assert.equal(speechScore('Recuerda llamar a María el lunes a las seis.').detailsCorrect,false);
  assert.equal(speechScore('').errorRate,1);
});

test('automático pondera precisión, velocidad y memoria; sin prueba sugiere Base',()=>{
  assert.equal(recommendedModel(items),'base');
  assert.equal(recommendedModel(items,{tiny:timing(.3),base:timing(.8),small:timing(3)}),'base');
  assert.equal(recommendedModel(items,{tiny:timing(.3),base:timing(.8),small:timing(1.5)}),'small');
  assert.equal(recommendedModel(items,{tiny:timing(.3,speechScore('llamar maría lunes seis')),base:timing(3)}),'base');
  const constrained=items.map(model=>({...model,fits:model.id==='tiny'}));
  assert.equal(recommendedModel(constrained,{small:timing(.5)}),'tiny');
});

test('selección manual no cambia a otro modelo por su cuenta',()=>{
  assert.equal(selectVoiceModel('small',status,{}),'small');
  assert.equal(selectVoiceModel('api',null),null);
  assert.throws(()=>selectVoiceModel('small',{available:true,models:[items[0]]},{}),/Descarga/);
  assert.throws(()=>selectVoiceModel('auto',{available:true,models:[{...items[0],fits:false}]},{}),/memoria/);
  assert.throws(()=>selectVoiceModel('base',null,{}),/Android/);
});

test('convierte muestras a PCM monofónico con orden de bytes correcto',()=>{
  assert.deepEqual([...decodeToPcm(new Float32Array([-2,-.5,0,.5,2]))],[0,128,0,192,0,0,0,64,255,127]);
  assert.equal(audioFilename('audio/mp4'),'mensaje.m4a');
  assert.equal(audioFilename('audio/webm;codecs=opus'),'mensaje.webm');
});

test('éxito local no toca la API ni pide autorización',async()=>{
  const unexpected=()=>assert.fail('Se intentó usar la red');
  assert.equal(await transcribeRecording({
    mode:'base',blob:{},local:async()=> 'Texto local',remote:unexpected,authorize:unexpected
  }),'Texto local');
});

test('fallback solo envía el audio ante autorización expresa para esa grabación',async()=>{
  const blob={},events=[];
  const opts={mode:'auto',blob,local:async()=>{throw Error('Falló');},
    remote:async audio=>{assert.equal(audio,blob);events.push('api');return 'Texto remoto';}};
  await assert.rejects(transcribeRecording({...opts,authorize:()=>{events.push('no');return false;}}),/Falló/);
  assert.equal(await transcribeRecording({...opts,authorize:()=>{events.push('sí');return true;}}),'Texto remoto');
  assert.deepEqual(events,['no','sí','api']);
});

test('cancelar una operación local nunca causa una transferencia',async()=>{
  const controller=new AbortController();
  const unexpected=()=>assert.fail('Se intentó usar la red');
  await assert.rejects(transcribeRecording({mode:'tiny',blob:{},signal:controller.signal,
    local:async()=>{controller.abort();throw Error('Cancelado');},remote:unexpected,authorize:unexpected}),{name:'AbortError'});
  assert.equal(await transcribeRecording({mode:'api',blob:{},local:unexpected,remote:async()=> 'API'}),'API');
});
