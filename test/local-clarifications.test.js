import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planLocalTurn } from '../src/local-assistant.js';
import { unpack } from '../src/luna-intents-runtime.js';
import { prepareAgendaAction } from '../src/agenda-drafts.js';

const model=unpack(readFileSync(new URL('../src/luna-intents.bin',import.meta.url)));
const reference=new Date(2098,11,15,10);
const nextDay='2098-12-16';
const run=(text,draft)=>planLocalTurn(model,text,{reference,draft});

test('consulta de sólo lectura: mantiene las 2 horas, y respeta hora explícita',()=>{
  for(const [phrase,times] of [
    ['¿Qué tengo mañana a la una?',['01:00','13:00']],
    ['Dime qué citas tengo mañana a las 9:15',['09:15','21:15']],
    ['¿Qué tengo mañana a las nueve de la noche?',['21:00']],
    ['¿Qué recordatorios tengo mañana a las 22:10?',['22:10']],
    ['¿Qué tengo mañana a las 12?',['00:00','12:00']]
  ]){
    const result=run(phrase);
    assert.equal(result.kind,'tasks',phrase);
    assert.equal(result.args.dateFrom,nextDay,phrase);
    assert.deepEqual(result.times,times,phrase);
  }
});

test('corrección explícita: usa el segundo día en un borrador y nunca confirma sola',()=>{
  const plan=run('Agenda  natación el lunes, no, mejor el domingo a las 9:20');
  assert.equal(plan.kind,'action');
  assert.equal(plan.args.title,'natación');
  assert.equal(new Date(plan.args.date+'T12:00').getDay(),0);
  assert.deepEqual(plan.times,['09:20','21:20']);
  const result=prepareAgendaAction({action:plan.action,input:plan.args,requestId:'test',tasks:[],people:[],now:reference,local:true});
  assert.equal(result.draft.missingField,'time');
  assert.equal(result.item,undefined);
  assert.deepEqual(run('De la tarde',{...result.draft,suggestedTimes:plan.times}).args,{time:'21:20'});
});

test('una corrección de contacto modifica el borrador pero pide aclarar la hora',()=>{
  const draft={action:'crear_tarea',missingField:'time',args:{title:'Comer',date:nextDay},local:true};
  const plan=run('A las 2 con Emilio, perdón, con Sofía, Emilio no puede',draft);
  assert.equal(plan.resume,true);
  assert.deepEqual(plan.args,{personName:'Sofía',aclarar:'time'});
  assert.deepEqual(plan.times,['02:00','14:00']);
});

test('variantes: pregunta por el dato preciso o explica el límite sin proponer una mutación',()=>{
  for(const [phrase,topic,answer] of [
    ['No me anotes nada para el lunes','sin_cambios',/No hice cambios/],
    ['Anoche compré regalos con Leo','sin_cambios',/No programé/],
    ['Me da flojera comprar fruta mañana','sin_cambios',/No programé/],
    ['Ya no voy a ir con Leo','sin_cambios',/Si quieres cancelar/],
    ['Si hace frío, el martes compro una chamarra','condicion',/hora fija/],
    ['Cuando llegue al taller recuérdame llamar a Emma','condicion',/hora fija/],
    ['Avísame 20 minutos antes de la conferencia','referencia',/evento/],
    ['Igual que ayer pero a las 11','referencia',/copiarla o moverla/],
    ['Mueve mi examen para antes de la reunión','referencia',/dos tareas/],
    ['Cada primer martes del mes subir el archivo','repeticion',/próxima fecha/],
    ['Correr martes, jueves y sábado a las 8, excepto la próxima semana','repeticion',/fecha debe empezar/],
    ['Recuérdame estirar cada 2 horas','repeticion',/empezar la repetición/],
    ['Reunión con Rosa y luego comida con Nora','varias',/empieza o desde que termina/],
    ['El jueves que viene no, el otro, pago la renta','correccion',/descartas/],
    ['Llevar agua, ah no, ya hay, mejor jugo','correccion',/llevar jugo/],
    ['Reunión a las 2, o sea, salgo a las 2 pero es a las 3','correccion',/evento es a las 3/],
    ['Recuérdame a medianoche del martes llamar a Emma','hora',/00:00.*00:00/],
    ['Desayuno a las doce y media de la madrugada','hora',/00:30/],
    ['Un cuarto para las nueve llamo al técnico','hora',/08:45.*20:45/],
    ['La reunión es dentro de ocho días','fecha',/próxima semana.*ocho días exactos/],
    ['Para la quincena pago el internet','fecha',/15, fin de mes/],
    ['Para el 12 necesito el contrato','fecha',/De qué mes/],
    ['Pasado mañana, por la tarde, voy al parque','hora',/hora exacta/],
    ['Pasar con Luz a la clínica','persona',/persona y un lugar/],
    ['Visitar a Abril en mayo','persona',/fecha exacta/],
    ['hoy 9 centro luz no se me olvide','mensaje_corto',/lugar o la tarea/],
  ]){
    const plan=run(phrase);
    assert.equal(plan?.kind,'reply',phrase);
    assert.equal(plan.topic,topic,phrase);
    assert.match(plan.text,answer,phrase);
  }
});

test('abre una aclaración de persona con la hora y el día ya resueltos',()=>{
  const result=run('agndame mñn pan c/ mi ama a ls 8am');
  assert.equal(result.kind,'action');
  assert.equal(result.personMeaning,'mother');
  assert.equal(result.args.title,'pan');
  assert.equal(result.args.time,'08:00');
});

test('las peticiones con hora imprecisa dejan un borrador, sin inventar el asunto',()=>{
  for(const phrase of ['recuerdame lo d la tarea xfa al rato','Avisame lo d la tarea xfa en un rato','Recuérdame eso más tarde, por favor']){
    const plan=run(phrase);
    assert.equal(plan.kind,'action',phrase);
    assert.equal(plan.args.title,undefined,phrase);
    assert.equal(plan.args.date,'2098-12-15',phrase);
    assert.equal(plan.args.aclarar,'time',phrase);
    assert.match(plan.timeQuestion,/qué tarea/);
  }
  const plan=run('Recuérdame llevar el auto mañana más tarde');
  assert.equal(plan.args.title,'llevar el auto');
  assert.equal(plan.args.date,nextDay);
  assert.equal(plan.args.time,undefined);
  assert.notEqual(run('Recuérdame ir con Ana al rato')?.kind,'action');
});

test('la orden de tomar nota conserva el contenido sin transformarlo en una alarma',()=>{
  const plan=run('Toma nota: llamar a recepción cada 2 horas');
  assert.equal(plan.kind,'note-draft');
  assert.equal(plan.content,'llamar a recepción cada 2 horas');
});

test('calcula el aviso sólo con una coincidencia futura exacta y conserva el cambio de día',()=>{
  const phrase='Avísame una hora antes del concierto';
  const event={id:'1',title:'Concierto',date:nextDay,time:'00:30'};
  const plan=planLocalTurn(model,phrase,{reference,tasks:[event]});
  assert.deepEqual(plan.args,{title:'Aviso: Concierto',date:'2098-12-15',time:'23:30'});
  const both=planLocalTurn(model,phrase,{reference,tasks:[event,{...event,id:'2',time:'17:00'}]});
  assert.equal(both.kind,'reply');
  assert.match(both.text,/única coincidencia/);
});

test('no confunde una frase citada, una negación o una línea nueva con autorización',()=>{
  for(const phrase of [
    '«Ponme gym el lunes, no, mejor el martes a las 6»',
    'No me agendes ir al banco a las 7',
    'Agéndame comprar pan\nEl jueves pagar la renta',
    'Agéndame llevar a Rosa; mañana pagar la luz'
  ])assert.notEqual(run(phrase)?.kind,'action',phrase);
});
