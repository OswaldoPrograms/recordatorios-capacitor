import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveCalendarDate, describeMessageTime } from '../src/calendar-context.js';
import { planLocalTurn } from '../src/local-assistant.js';
import { latestChoiceContext } from '../src/local-followup.js';
import { unpack } from '../src/luna-intents-runtime.js';

const model=unpack(readFileSync(new URL('../src/luna-intents.bin',import.meta.url)));
const ref=new Date(2026,11,14,17,25);
const plan=(s,options={})=>planLocalTurn(model,s,{reference:ref,...options});

test('el huso registrado mantiene fecha, mes, año y hora aunque cambie el día en UTC',()=>{
  const t=describeMessageTime({createdAt:'2026-12-15T01:25:03Z',timeZone:'America/Mexico_City'});
  assert.equal(t.phrase,'lunes 14 de diciembre de 2026, 19:25:03 (America/Mexico_City)');
  assert.equal(t.civil.getDate(),14);
  assert.equal(t.civil.getHours(),19);
  const tokyo=describeMessageTime({createdAt:'2026-12-31T17:30:00Z',timeZone:'Asia/Tokyo'});
  assert.equal(tokyo.phrase,'viernes 1 de enero de 2027, 02:30:00 (Asia/Tokyo)');
  assert.doesNotThrow(()=>describeMessageTime({createdAt:'inválida',timeZone:'Inválida'}));
});

const readings=[
  ['hoy','2026-12-14'],['mañana','2026-12-15'],['pasado mañana','2026-12-16'],['ayer','2026-12-13'],['anteayer','2026-12-12'],
  ['antes de ayer','2026-12-12'],['miércoles pasado','2026-12-09'],['viernes que viene','2026-12-18'],['próximo lunes','2026-12-21'],
  ['martes de la próxima semana','2026-12-22'],['hace 2 semanas','2026-11-30'],['dentro de 3 semanas','2027-01-04'],['en 20 días','2027-01-03'],
  ['3 de este mes','2026-12-03'],['el día 3 del mes pasado','2026-11-03'],['el 3 del mes que viene','2027-01-03'],['8 del próximo mes','2027-01-08'],
  ['el último día de este mes','2026-12-31'],['último día del mes siguiente','2027-01-31'],['último día del mes pasado','2026-11-30'],
  ['2027-01-02','2027-01-02'],['03/01/2027','2027-01-03'],['4.01.2027','2027-01-04'],['19 de setiembre de 2027','2027-09-19'],['25 de diciembre del 2026','2026-12-25']
];
for(const [fragment,date] of readings)test(`consulta de calendario: ${fragment}`,()=>{
  const p=plan(`¿Qué tenía ${fragment}?`);
  assert.equal(p?.kind,'tasks');assert.equal(p.args.dateFrom,date);assert.equal(p.args.dateTo,date);
});

const impossible=['31 de abril de 2027','29 de febrero de 2027','30/02/2028','2027-00-21','2027-04-31','2027-12-32','31 del mes pasado','00/12/2026','12/13/2026'];
for(const fragment of impossible)test(`no inventa una fecha válida para ${fragment}`,()=>{
  const p=plan(`Agéndame revisar el archivo el ${fragment}`);
  const result=resolveCalendarDate(fragment,ref);
  assert.equal(result?.issue,'invalid');
  assert.ok(!p?.args?.date);
  assert.equal(plan(`¿Qué tenía ${fragment}?`)?.kind,'reply');
});

test('años bisiestos, finales de mes y un 31 que no se desplaza a marzo',()=>{
  const jan=new Date(2028,0,31,23,55);
  assert.equal(resolveCalendarDate('mañana',jan).date,'2028-02-01');
  assert.equal(resolveCalendarDate('último día del mes siguiente',jan).date,'2028-02-29');
  assert.equal(resolveCalendarDate('31 del mes siguiente',jan).issue,'invalid');
  assert.equal(resolveCalendarDate('29 de febrero de 2028',jan).date,'2028-02-29');
  assert.equal(resolveCalendarDate('29/2/2100',jan).issue,'invalid');
  assert.equal(resolveCalendarDate('29/2/2000',jan,{read:true}).date,'2000-02-29');
});

test('fechas pasadas sólo se proponen, no se convierten automáticamente',()=>{
  for(const phrase of ['Agéndame pagar el internet el 3 de este mes','Recuérdame el 3 de este mes pagar el internet']){
    const p=plan(phrase);
    assert.equal(p.args.title,'pagar el internet');
    assert.equal(p.args.date,undefined);
    assert.equal(p.args.aclarar,'date');
    assert.deepEqual(p.dateOptions,['2027-01-03']);
    assert.match(p.dateQuestion,/14 de diciembre de 2026.*3 de diciembre de 2026 ya pasó.*3 de enero de 2027/);
  }
  assert.deepEqual(plan('Agéndame pagar el internet ayer').dateOptions,[]);
  assert.equal(plan('¿Qué tenía el 1/1/2027?').args.dateFrom,'2027-01-01');
  assert.match(plan('¿Qué tenía 5/12/26?').text,/año completo/);
  assert.match(plan('¿Qué tenía el día 5?').text,/mes y año/);
});

test('distingue la hora vencida de una ambigua y separa medianoche de mediodía',()=>{
  assert.match(plan('Agéndame pagar la luz hoy a las 14:00').timeQuestion,/17:25.*ya pasó/);
  assert.deepEqual(plan('Agéndame pagar la luz hoy a las 3').times,['03:00','15:00']);
  assert.equal(plan('Agéndame pagar la luz mañana al mediodía').args.time,'12:00');
  assert.match(plan('Agéndame pagar la luz mañana a medianoche').timeQuestion,/inicio de ese día/);
  assert.match(plan('Agéndame pagar la luz mañana a las 25:00').timeQuestion,/no es válida/);
  assert.match(plan('Agéndame pagar la luz mañana a las 10:99').timeQuestion,/no es válida/);
  assert.deepEqual(plan('¿Qué tenía ayer en la mañana?').daypart,['06:00','12:00']);
});

test('los periodos abarcan lunes a domingo y pasan de diciembre a enero',()=>{
  assert.deepEqual(plan('¿Qué tenía la semana pasada?').args,{dateFrom:'2026-12-07',dateTo:'2026-12-13',status:'all'});
  assert.deepEqual(plan('¿Qué pendientes tengo el próximo mes?').args,{dateFrom:'2027-01-01',dateTo:'2027-01-31',status:'pending'});
  assert.deepEqual(plan('¿Qué tengo la próxima semana?').args,{dateFrom:'2026-12-21',dateTo:'2026-12-27',status:'all'});
  assert.deepEqual(plan('¿Qué tengo la siguiente semana?').args,{dateFrom:'2026-12-21',dateTo:'2026-12-27',status:'all'});
});

test('acepta las formas de decir la semana siguiente sin cambiar el día ni adivinar la hora',()=>{
  for(const week of ['la siguiente semana','la semana siguiente','la semana que viene','la próxima semana']){
    const phrase=`Recuérdame llamar a mi mamá, el lunes de ${week} a las 8`;
    const event=plan(phrase);
    assert.equal(event?.kind,'action',phrase);
    assert.deepEqual(event.args,{title:'llamar a mi mamá',date:'2026-12-21',aclarar:'time'},phrase);
    assert.deepEqual(event.times,['08:00','20:00'],phrase);
  }
  const thursday=new Date(2026,11,31,19);
  assert.equal(plan('¿Qué tengo el lunes de la siguiente semana?',{reference:thursday}).args.dateFrom,'2027-01-04');
  assert.equal(plan('Recuérdame llamar a mi mamá el lunes de la siguiente semana',{reference:thursday}).args.date,'2027-01-04');
  assert.equal(plan('Recuérdame llamar a mi mamá, el lunes de la siguiente semana a las 8 de la noche').args.time,'20:00');
  assert.notEqual(plan('No me recuerdes llamar a mi mamá, el lunes de la siguiente semana a las 8')?.kind,'action');
});

test('los nombres y números de un título no se convierten en fechas por accidente',()=>{
  assert.equal(plan('Agéndame revisar folio 39').args.title,'revisar folio 39');
  for(const s of ['Recuérdame llamar al doctor Mañana a las 10','Recuérdame ir con Abril el 3 de este mes','No me agendes nada el 3 de este mes','«Agéndame para el 3 de este mes»']){
    assert.notEqual(plan(s)?.kind,'action',s);
  }
});

test('una misma tarea admite el día y la hora antes o después de la acción',()=>{
  const options={reference:new Date(2026,11,15,17,25)};
  const phrases=[
    'Recuérdame que el lunes debo de llevar lonche al trabajo a las tres',
    'Recuérdame que debo llevar lonche al trabajo el lunes a las tres',
    'Recuérdame llevar lonche al trabajo a las tres el lunes',
    'Recuérdame que el lunes a las tres tengo que llevar lonche al trabajo',
    'Recuérdame que a las tres el lunes debo llevar lonche al trabajo',
    'Recuérdame a las tres llevar lonche al trabajo el lunes'
  ];
  for(const phrase of phrases){
    const event=plan(phrase,options);
    assert.equal(event?.action,'crear_tarea',phrase);
    assert.deepEqual(event.args,{title:'llevar lonche al trabajo',date:'2026-12-21',aclarar:'time'},phrase);
    assert.deepEqual(event.times,['03:00','15:00'],phrase);
  }
  const explicit=plan('Recuérdame que el lunes a las tres de la tarde debo llevar lonche al trabajo',options);
  assert.deepEqual(explicit.args,{title:'llevar lonche al trabajo',date:'2026-12-21',time:'15:00'});
  const missing=plan('Recuérdame que el lunes debo llevar lonche',options);
  assert.deepEqual(missing.args,{title:'llevar lonche',date:'2026-12-21'});
  assert.equal(plan(phrases[0]).args.aclarar,'date'); // dicho un lunes, «el lunes» puede ser hoy o en una semana
  assert.notEqual(plan('No me recuerdes que el lunes debo llevar lonche a las tres',options)?.kind,'action');
  assert.notEqual(plan('Recuérdame qué tareas tengo el lunes',options)?.kind,'action');
});

test('dos opciones con fecha fija, selección por nombre, empate y contexto no indefinido',()=>{
  const offered=plan('Mañana pago el internet y el jueves llevo el carro al taller');
  assert.deepEqual(offered.choices,[{title:'Pagar el internet',date:'2026-12-15'},{title:'Llevar el carro al taller',date:'2026-12-17'}]);
  const later=new Date(2026,11,15,8,5);
  const selected=plan('El pago del internet',{reference:later,choices:offered.choices});
  assert.deepEqual(selected.args,offered.choices[0]);
  assert.deepEqual(selected.remainingChoices,[offered.choices[1]]);
  assert.deepEqual(plan('la otra',{choices:selected.remainingChoices}).args,offered.choices[1]);
  const expired=plan('la primera',{reference:new Date(2026,11,18,8),choices:offered.choices});
  assert.equal(expired.args.date,undefined);
  assert.match(expired.dateQuestion,/fecha original.*ya pasó/);
  assert.equal(plan('el pago',{choices:[{title:'Pagar luz',date:'2026-12-15'},{title:'Pagar agua',date:'2026-12-17'}]}).kind,'reply');
  assert.equal(plan('Ya pagué el internet',{choices:offered.choices}),null);
  assert.equal(plan('¿Qué tengo mañana?',{choices:offered.choices}).kind,'tasks');
  assert.equal(plan('descarta las opciones',{choices:offered.choices}).choices.length,0);
  const m=(id,fields={})=>({id,role:'user',...fields});
  assert.deepEqual(latestChoiceContext([m('prior',{localChoices:offered.choices}),m('now')],'now'),offered.choices);
  assert.equal(latestChoiceContext([m('prior',{localChoices:offered.choices}),...Array.from({length:12},(_,i)=>m(String(i))),m('now')],'now'),null);
});
