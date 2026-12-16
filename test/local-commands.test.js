import test from 'node:test';
import assert from 'node:assert/strict';
import { planLocalTurn } from '../src/local-assistant.js';
import { examples, localProposal, scores, askLocalServer } from '../scripts/evaluate-luna-chat.mjs';

test('las 90 frases de control no proponen escrituras para otras operaciones',()=>{
  const rows=examples().map(r=>({...r,action:localProposal(r.text)}));
  assert.equal(new Set(rows.map(r=>r.text)).size,90);
  assert.equal(scores(rows).wrongProposals,0);
});

test('preguntas, condiciones, citas textuales y cambios ajenos a la agenda no crean borradores',()=>{
  for(const text of [
    'Mi contador dijo: reagenda la cita para el martes',
    '«Recuérdame enviar la factura mañana» fue lo que dijo Ana',
    'Si llueve, pásalo al viernes','No muevas la cita del dentista',
    'Quizá mueve mi consulta al lunes','Cambia el color de la app',
    'Pásame el número de mi hermana','¿Qué tengo mañana a las 7?'
  ])assert.notEqual(planLocalTurn(text)?.kind,'action',text);
});

test('consultas y borradores de agenda se interpretan sin cargar pesos',()=>{
  const reference=new Date(2026,11,16,10);
  const plan=text=>planLocalTurn(text,{reference});
  assert.equal(plan('¿Qué tareas tengo mañana?').kind,'tasks');
  assert.equal(plan('Busca la nota del cierre contable').args.query,'cierre contable');
  assert.deepEqual(plan('Crea un recordatorio: pagar la luz mañana a las 17:00').args,
    {title:'pagar la luz',date:'2026-12-17',time:'17:00'});
  assert.equal(plan('Reagenda la consulta para mañana a las 16:00').action,'actualizar_tarea');
});

test('el comparador está aislado, usa texto de prueba y rechaza salidas no permitidas',async t=>{
  const record={accion:'crear',titulo:'Ir al banco',dia:'mañana',hora:'',persona:'',preguntar:'¿AM o PM?'};
  const prompt='Recuérdame ir al banco mañana a las 7';
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'http://127.0.0.1:8080/v1/chat/completions');
    assert.equal(options.redirect,'error');
    const {messages,tools}=JSON.parse(options.body);
    assert.equal(messages.length,2);assert.equal(messages[1].content,prompt);
    assert.equal(tools,undefined);
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(record)}}]})};
  });
  assert.deepEqual(await askLocalServer(prompt),record);
  record.accion='eliminar';
  await assert.rejects(askLocalServer(prompt),/no válida/);
});

test('el informe separa las respuestas inválidas de los cambios erróneos',()=>{
  const rows=[{expected:'crear',action:'crear',ms:180},{expected:'consultar',action:'reagendar',ms:470},{expected:'consultar',error:'timeout'}];
  assert.deepEqual(scores(rows),{total:3,correct:1,unclear:0,invalid:1,wrongProposals:1,p50ms:180,p95ms:470});
});
