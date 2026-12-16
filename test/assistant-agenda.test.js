import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as drafts from '../src/agenda-drafts.js';
import * as reminders from '../src/reminders.js';
import * as assistantView from '../src/assistant-view.js';
import * as repliesText from '../src/assistant-replies.js';
import { publicNote, searchNotes } from '../src/notes.js';
import { historyThrough, historyTimeReferences } from '../src/chat-queue.js';
import { localDraftControl, planLocalTurn } from '../src/local-assistant.js';
import { describeMessageTime } from '../src/calendar-context.js';
import { latestChoiceContext, latestReferenceFocus, makeReferenceFocus } from '../src/local-followup.js';

// Run the production tool definitions and chat loop without the Android DOM or a live AI provider.
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const agentSource=source.slice(source.indexOf('const tools=['),source.indexOf('function addMessage('));
function harness(replies,languageUi={interpret:async()=>null}) {
  const state={tasks:[],notes:[],people:[{id:'a',name:'Ana Pérez'},{id:'b',name:'Ana Díaz'}],chat:[],
    ai:{key:'test',model:'test',endpoint:'https://example.invalid'},preferences:{}};
  const requests=[],writes=[],alarms=[];
  const {agent,getLocalTurn}=runInNewContext(agentSource+'\n({agent,getLocalTurn})',{
    languageUi,...drafts,...reminders,...assistantView,...repliesText,publicNote,searchNotes,state,localDraftControl,planLocalTurn,describeMessageTime,latestChoiceContext,latestReferenceFocus,makeReferenceFocus,historyTimeReferences,
    fetch:async(_url,opts)=>{
      requests.push(JSON.parse(opts.body));
      assert.ok(replies.length,'El proveedor recibió una llamada inesperada.');
      const tool_calls=replies.shift().map(([name,args],i)=>({id:String(i),function:{name,arguments:JSON.stringify(args)}}));
      return {ok:true,json:async()=>({choices:[{message:{role:'assistant',tool_calls}}]})};
    },
    location:{origin:'https://example.invalid'},
    personRules:()=>'',person:id=>state.people.find(p=>p.id===id),
    saveChatQueue:async()=>writes.push('chat'),
    storage:{saveCollections:async()=>writes.push('agenda')},
    renderAll:()=>{},scheduleCloudBackup:()=>{},cancel:async()=>alarms.push('cancel'),
    notify:async()=>alarms.push('notify'),fmt:task=>task.date+' '+task.time
  });
  const send=async(content,createdAt=new Date().toISOString(),draftReply,timeZone)=>{
    const message={id:'message-'+state.chat.length,role:'user',content,createdAt,draftReply,timeZone};
    state.chat.push(message);
    return agent([{role:'user',content}],message);
  };
  const sendLocal=async(content,createdAt=new Date().toISOString(),draftReply,timeZone)=>{
    const message={id:'message-'+state.chat.length,role:'user',content,createdAt,draftReply,timeZone};
    state.chat.push(message);
    const plan=await getLocalTurn(message);
    return agent(historyThrough(state.chat,message.id),message,plan,false);
  };
  return {state,requests,writes,alarms,send,sendLocal};
}

test('sin API: el chat busca tareas por semana y notas sin enviar el contenido al proveedor',async()=>{
  const app=harness([]);
  app.state.ai={};
  app.state.tasks.push({id:'a',title:'Revisar la balanza',date:'2026-12-16',time:'15:00'},
    {id:'b',title:'Tarea de otra semana',date:'2026-12-21',time:'15:00'});
  app.state.notes.push({id:'n',title:'Excel de gastos',content:'Conciliar el saldo de bancos'});
  const reference=new Date(2026,11,14,11).toISOString();
  const answer=await app.sendLocal('Dame tareas de esta semana',reference);
  assert.match(answer,/Revisar la balanza/);
  assert.doesNotMatch(answer,/otra semana/);
  assert.equal(await app.sendLocal('Dame los recordatorios de esta semana',reference),answer);
  assert.match(await app.sendLocal('Busca la nota de Excel',reference),/Encontré una nota/);
  assert.equal(app.state.chat.at(-1).noteResults[0].id,'n');
  assert.equal(app.requests.length,0);
  assert.deepEqual(app.writes,[]);
});

const contextWhen='2098-12-14T16:30:00-06:00', contextZone='America/Mexico_City';
function contextAgenda(app){
  app.state.tasks.push(...[['a','Pagar el internet','10:00'],['b','Llevar el carro al taller','12:00']].map(([id,title,time])=>({id,title,time,date:'2098-12-15',notes:'',priority:'medium',tags:[],repeat:'none',completed:false})));
  return (text,when=contextWhen)=>app.sendLocal(text,when,undefined,contextZone);
}

test('retoma una lista ambigua, conserva el día original tras medianoche y solo guarda el cambio al confirmar',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  await chat('¿Qué tareas tengo mañana?');
  assert.match(await chat('Pásala para mañana a las 18:00'),/1\. Pagar el internet[\s\S]+2\. Llevar el carro/);
  app.state.chat=JSON.parse(JSON.stringify(app.state.chat));
  const next='2098-12-15T09:00:00-06:00';
  assert.match(await chat('La segunda',next),/Guardamos/);
  const draft=app.state.chat.at(-1).agendaDraft;
  assert.equal(draft.args.id,'b');
  assert.equal(draft.args.date,'2098-12-15');
  assert.equal(draft.args.time,'18:00');
  assert.equal(app.state.tasks[1].time,'12:00');
  assert.match(await chat('Guardar',next),/Actualicé.*Llevar el carro/);
  assert.equal(app.state.tasks[0].time,'10:00');
  assert.equal(app.state.tasks[1].time,'18:00');
  assert.match(await chat('¿Y a qué hora era?',next),/Llevar el carro.*18:00/);
  assert.deepEqual(app.requests,[]);
});

test('pide aclarar la hora y conserva las dos opciones al elegir tarea por su título',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  await chat('¿Qué tareas tengo mañana?');
  await chat('Mueve esa tarea para pasado mañana a las 8');
  assert.match(await chat('Pagar el internet'),/hora exacta/);
  const draft=app.state.chat.at(-1).agendaDraft;
  assert.deepEqual(draft.suggestedTimes,['08:00','20:00']);
  assert.equal(draft.args.date,'2098-12-16');
  assert.match(await chat('¿En qué quedamos?'),/hora exacta/);
  assert.match(await chat('De la noche'),/Guardamos/);
  assert.ok(!app.writes.includes('agenda'));
});

test('lee la nota elegida con su contenido actual, sin enviar al proveedor',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  app.state.notes.push({id:'x',title:'Excel ingresos',content:'Contenido viejo',updatedAt:'2098-12-14'},
    {id:'y',title:'Excel salidas',content:'Borrador',updatedAt:'2098-12-13'});
  await chat('Busca la nota de Excel');
  const selection=await chat('¿Qué dice?');
  assert.match(selection,/1\. Excel ingresos[\s\S]+2\. Excel salidas/);
  app.state.chat=JSON.parse(JSON.stringify(app.state.chat));
  app.state.notes[1].content='Saldo conciliado: 150 pesos.';
  const answer=await chat('La segunda');
  assert.match(answer,/Excel salidas[\s\S]+150 pesos/);
  assert.doesNotMatch(answer,/Borrador|Contenido viejo/);
  assert.deepEqual(app.requests,[]);
});

test('no cambia la numeración si desaparece un resultado ni ejecuta una orden negada o una pregunta',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  await chat('¿Qué tareas tengo mañana?');
  await chat('Muévela para pasado mañana');
  app.state.tasks.shift();
  assert.match(await chat('La primera'),/ya no está disponible/);
  assert.match(await chat('¿Pásala para pasado mañana?'),/No hice cambios/);
  assert.match(await chat('No la muevas para pasado mañana'),/No cambié tu agenda/);
  await chat('La segunda');
  assert.ok(app.state.chat.every(message=>!message.agendaDraft));
  assert.deepEqual(app.writes,[]);
});

test('un resultado vacío o contexto vencido no retoma una tarea anterior',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  await chat('¿Qué tareas tengo mañana?');
  assert.match(await chat('¿Y cuándo era la segunda?'),/Llevar el carro.*12:00/);
  await chat('Dame tareas de hoy');
  assert.match(await chat('¿Y a qué hora era?'),/No encontré una tarea en la última consulta/);
  await chat('¿Qué tareas tengo mañana?');
  for(let i=0;i<8;i++)await chat('Gracias');
  assert.match(await chat('¿Y a qué hora era?'),/A qué tarea te refieres/);
  assert.match(await chat('¿Puedes moverla para pasado mañana?'),/Qué tarea quieres cambiar/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.id,undefined);
  assert.ok(!app.writes.includes('agenda'));
});

test('solo consulta el contacto vinculado a la tarea elegida',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  app.state.tasks[0].personId='a';
  app.state.tasks[1].personId='b';
  await chat('¿Qué tareas tengo mañana?');
  assert.match(await chat('¿Y con quién era?'),/A qué tarea te refieres/);
  const answer=await chat('La primera');
  assert.match(answer,/Pagar el internet.*Ana Pérez/);
  assert.doesNotMatch(answer,/Ana Díaz/);
  assert.deepEqual(app.requests,[]);
});

test('una corrección breve retoma el borrador, pero una solicitud independiente sigue siendo independiente',async()=>{
  const app=harness([]), chat=contextAgenda(app);
  await chat('¿Qué tareas tengo mañana?');
  assert.match(await chat('Recuérdame conciliar el banco mañana a las 19:00'),/Guardamos/);
  assert.match(await chat('Mejor pasado mañana'),/Guardamos/);
  const draft=app.state.chat.at(-1).agendaDraft;
  assert.equal(draft.args.date,'2098-12-16');
  assert.equal(draft.args.time,'19:00');
  assert.equal(draft.args.title,'conciliar el banco');
  assert.equal(draft.args.id,undefined);
  assert.ok(!app.writes.includes('agenda'));
});

test('sin API: abre apuntes con errores de dedo y consulta pendientes con abreviaturas',async()=>{
  const app=harness([]), when='2098-12-14T17:25:00-06:00';
  app.state.notes.push({id:'n',title:'Costos del vivero',content:'Revisar el precio de la tierra'});
  app.state.tasks.push({id:'t',title:'Revisar presupuesto',date:'2098-12-15',time:'20:00',completed:false});
  assert.match(await app.sendLocal('Encuntra el apunte de costos',when),/Encontré una nota/);
  assert.match(await app.sendLocal('Q pendientes tengo mñn a las ocho',when),/20:00: Revisar presupuesto/);
  assert.deepEqual(app.writes,[]);
  assert.deepEqual(app.requests,[]);
});

test('sin API: consulta ambas horas sin mutar ni incluir citas de otras horas',async()=>{
  const app=harness([]);
  const reference=new Date(2099,11,14,11).toISOString();
  app.state.tasks.push(...[['a','Desayuno','07:00'],['b','Cena','19:00'],['c','Junta','11:00']].map(([id,title,time])=>({id,title,time,date:'2099-12-15'})));
  const answer=await app.sendLocal('¿Qué tengo mañana a las 7?',reference);
  assert.match(answer,/07:00: Desayuno/);
  assert.match(answer,/19:00: Cena/);
  assert.doesNotMatch(answer,/Junta/);
  assert.match(await app.sendLocal('Avísame una hora antes del partido',reference),/De qué evento/);
  assert.deepEqual(app.writes,[]);
  assert.deepEqual(app.requests,[]);
});

test('sin API: tomar nota ofrece revisión pero no activa tareas ni guarda una nota todavía',async()=>{
  const app=harness([]);
  const answer=await app.sendLocal('Tómame nota: llamar a recepción cada 2 horas');
  assert.match(answer,/borrador de nota.*sin programar/);
  assert.equal(app.state.chat.at(-1).noteDraft,'llamar a recepción cada 2 horas');
  assert.equal(app.state.notes.length,0);
  assert.equal(app.state.tasks.length,0);
  assert.deepEqual(app.alarms,[]);
});

test('«al rato»: guarda la hora parcial tras recuperar el chat y sigue esperando el título',async()=>{
  const app=harness([]), when='2098-12-14T17:25:00-06:00', zone='America/Mexico_City';
  assert.match(await app.sendLocal('recuerdame lo d la tarea xfa al rato',when,undefined,zone),/qué tarea.*hora/);
  app.state.chat=JSON.parse(JSON.stringify(app.state.chat));
  assert.match(await app.sendLocal('A las 7 pm',when,undefined,zone),/Anoté las 19:00.*Qué tarea/);
  const pending=app.state.chat.at(-1).agendaDraft;
  assert.equal(pending.args.time,'19:00');
  assert.equal(pending.args.date,'2098-12-14');
  assert.equal(pending.args.title,undefined);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Entregar el informe',when,undefined,zone),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Guardar',when,undefined,zone),/Agendé.*Entregar el informe.*19:00/);
  assert.equal(app.state.tasks.length,1);
  assert.equal(app.requests.length,0);
});

test('«al rato»: acepta título antes de la hora y no convierte una consulta o un «sí» en el título',async()=>{
  const app=harness([]), when='2098-12-14T17:25:00-06:00', zone='America/Mexico_City';
  const send=text=>app.sendLocal(text,when,undefined,zone);
  await send('Recuérdame lo de la tarea al rato');
  assert.match(await send('Matemáticas'),/hora exacta/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.title,'Matemáticas');
  assert.match(await send('A las 8'),/hora exacta/);
  assert.match(await send('De la noche'),/Guardamos/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.time,'20:00');

  const second=harness([]);
  const sendAgain=text=>second.sendLocal(text,when,undefined,zone);
  await sendAgain('Recuérdame lo de la tarea al rato');
  await sendAgain('A las 19:00');
  assert.match(await sendAgain('¿Qué fecha es hoy?'),/diciembre/);
  await sendAgain('Sí');
  assert.equal(second.state.chat.at(-1).agendaDraft,undefined);
  assert.match(await sendAgain('Contabilidad de costos'),/Guardamos/);
  assert.equal(second.state.chat.at(-1).agendaDraft.args.time,'19:00');
  assert.equal(second.state.tasks.length,0);
});

test('«al rato»: una hora que ya pasó no avanza sola al día siguiente',async()=>{
  const app=harness([]), when='2098-12-14T22:25:00-06:00', zone='America/Mexico_City';
  await app.sendLocal('Recuérdame entregar el informe al rato',when,undefined,zone);
  assert.match(await app.sendLocal('A las 7 pm',when,undefined,zone),/ya pasaron/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,'2098-12-14');
  assert.equal(app.state.tasks.length,0);
});

test('el lunes de la siguiente semana: propone las dos horas y solo guarda después de confirmar',async()=>{
  const app=harness([]), when='2098-12-15T19:25:00-06:00', zone='America/Mexico_City';
  const send=phrase=>app.sendLocal(phrase,when,undefined,zone);
  const reply=await send('Recuérdame llamar a mi mamá, el lunes de la siguiente semana a las 8');
  assert.match(reply,/08:00.*20:00/);
  const draft=app.state.chat.at(-1).agendaDraft;
  assert.equal(draft.args.title,'llamar a mi mamá');
  assert.equal(draft.args.date,'2098-12-22');
  assert.equal(draft.missingField,'time');
  assert.equal(app.state.tasks.length,0);
  assert.match(await send('De la noche'),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await send('Guardar'),/Agendé.*llamar a mi mamá.*20:00/);
  assert.equal(app.state.tasks[0].date,'2098-12-22');
  assert.equal(app.state.tasks[0].time,'20:00');
  assert.equal(app.requests.length,0);
});

test('recordatorio con el día antes de la tarea: conserva la hora ambigua y permite confirmarla',async()=>{
  const app=harness([]), when='2098-12-16T19:25:00-06:00', zone='America/Mexico_City';
  const send=phrase=>app.sendLocal(phrase,when,undefined,zone);
  const reply=await send('Recuérdame que el lunes debo de llevar lonche al trabajo a las tres');
  assert.match(reply,/03:00.*15:00/);
  const draft=app.state.chat.at(-1).agendaDraft;
  assert.equal(draft.args.title,'llevar lonche al trabajo');
  assert.equal(draft.args.date,'2098-12-22');
  assert.equal(draft.missingField,'time');
  assert.equal(app.state.tasks.length,0);
  assert.match(await send('De la tarde'),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await send('Guardar'),/Agendé.*llevar lonche al trabajo.*15:00/);
  assert.deepEqual([app.state.tasks[0].date,app.state.tasks[0].time],['2098-12-22','15:00']);
  assert.equal(app.requests.length,0);
});

test('si es lunes, conserva las opciones de hora mientras se aclara cuál lunes',async()=>{
  const app=harness([]), when='2098-12-15T19:25:00-06:00', zone='America/Mexico_City';
  const send=phrase=>app.sendLocal(phrase,when,undefined,zone);
  assert.match(await send('Recuérdame que el lunes debo de llevar lonche al trabajo a las tres'),/15 de diciembre.*22 de diciembre/);
  assert.match(await send('El próximo lunes'),/03:00.*15:00/);
  assert.match(await send('De la tarde'),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await send('Guardar'),/Agendé.*llevar lonche al trabajo.*15:00/);
  assert.deepEqual([app.state.tasks[0].date,app.state.tasks[0].time],['2098-12-22','15:00']);
});

test('un sí aclara «mi ama» tras restaurar el chat y no guarda hasta la orden final',async()=>{
  const app=harness([]);
  app.state.people.push({id:'madre',name:'Lucía',relationship:'madre'});
  const first='2098-12-14T23:45:00-06:00', next='2098-12-15T07:15:00-06:00', zone='America/Mexico_City';
  assert.match(await app.sendLocal('agndame mñn super c/ mi ama a ls 7pm',first,undefined,zone),/Ir al súper.*mañana a las 19:00.*te referías a «mi mamá»/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,'2098-12-15');
  assert.equal(app.state.chat.at(-1).agendaDraft.args.time,'19:00');
  assert.equal(app.state.chat.at(-1).agendaDraft.missingField,'personMeaning');
  app.state.chat=JSON.parse(JSON.stringify(app.state.chat));
  assert.match(await app.sendLocal('si',next,undefined,zone),/Guardamos/);
  assert.equal(app.state.chat.at(-1).agendaDraft.selectedPersonId,'madre');
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Guardar',next,undefined,zone),/Agendé.*súper.*Lucía/);
  assert.equal(app.state.tasks.length,1);
  assert.deepEqual({date:app.state.tasks[0].date,time:app.state.tasks[0].time},{date:'2098-12-15',time:'19:00'});
});

test('si no hay contacto, un sí no lo inventa y permite dejarlo sin asignar',async()=>{
  const app=harness([]), when='2098-12-14T18:30:00-06:00';
  await app.sendLocal('Agéndame mañana súper con mi ama a las 7pm',when);
  assert.match(await app.sendLocal('Sí, mi mamá',when),/No encontré a esa persona/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Sin asignar',when),/Guardamos/);
  assert.match(await app.sendLocal('Guardar',when),/Agendé/);
  assert.equal(app.state.tasks[0].personId,'');
});

test('la negación no se convierte en un nombre y permite corregir la persona',async()=>{
  const app=harness([]), when='2098-12-14T18:30:00-06:00';
  app.state.people.push({id:'x',name:'Elena Solís'});
  await app.sendLocal('Agéndame mañana súper con mi ama a las 7pm',when);
  assert.match(await app.sendLocal('No',when),/A qué persona/);
  assert.match(await app.sendLocal('Elena Solís',when),/Guardamos/);
  assert.equal(app.state.chat.at(-1).agendaDraft.selectedPersonId,'x');
  assert.equal(app.state.tasks.length,0);
});

test('los botones validan el contexto de la pregunta y una segunda respuesta no duplica el aviso',async()=>{
  const app=harness([]), when='2098-12-14T18:30:00-06:00';
  app.state.people.push({id:'madre',name:'Lucía',relationship:'madre'});
  await app.sendLocal('Agéndame mañana súper con mi ama a las 7pm',when);
  const sourceId=app.state.chat.at(-1).id;
  assert.match(await app.sendLocal('Sí, mi mamá',when,{sourceId,option:'meaning-yes'}),/Guardamos/);
  assert.match(await app.sendLocal('Sí, mi mamá',when,{sourceId,option:'meaning-yes'}),/ya no está disponible/);
  assert.equal(app.state.tasks.length,0);
});

test('sin API: opciones sobreviven al serializar el chat y a medianoche, y la segunda queda pendiente',async()=>{
  const app=harness([]);
  // El lunes 15 del reloj local; si el martes 16 responde, «mañana» no pasa al miércoles 17.
  const initial='2098-12-15T23:30:00-06:00';
  const next='2098-12-16T08:05:00-06:00';
  const zone='America/Mexico_City';
  assert.match(await app.sendLocal('Mañana pago el internet y el jueves llevo el carro al taller',initial,undefined,zone),/Cuál preparo primero/);
  app.state.chat=JSON.parse(JSON.stringify(app.state.chat));
  assert.match(await app.sendLocal('El pago del internet',next,undefined,zone),/qué hora/i);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,'2098-12-16');
  assert.match(await app.sendLocal('A las siete de la noche',next,undefined,zone),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Guardar',next,undefined,zone),/Agendé.*Pagar el internet/);
  assert.match(await app.sendLocal('La otra',next,undefined,zone),/qué hora/i);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.title,'Llevar el carro al taller');
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,'2098-12-18');
});

test('una fecha vencida abre un borrador que conserva la hora y espera confirmación de la nueva fecha',async()=>{
  const app=harness([]), when='2098-12-14T17:25:00-06:00', zone='America/Mexico_City';
  assert.match(await app.sendLocal('Recuérdame pagar el internet el 3 de este mes a las 19:00',when,undefined,zone),/3 de diciembre de 2098 ya pasó.*3 de enero de 2099/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,undefined);
  assert.match(await app.sendLocal('Sí',when,undefined,zone),/Guardamos/);
  assert.equal(app.state.chat.at(-1).agendaDraft.args.date,'2099-01-03');
  assert.equal(app.state.chat.at(-1).agendaDraft.args.time,'19:00');
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Guardar',when,undefined,zone),/Agendé/);
  assert.equal(app.state.tasks[0].date,'2099-01-03');
});

test('la IA remota recibe el calendario original en el prompt y en su herramienta de hora',async()=>{
  const app=harness([[['consultar_hora_actual',{}]],[['buscar_tareas',{}]],[]]);
  await app.send('Revisa esto', '2026-12-15T02:25:03Z',undefined,'America/Mexico_City');
  assert.match(app.requests[0].messages[0].content,/lunes 14 de diciembre de 2026, 20:25:03 \(America\/Mexico_City\).*2026-12-14T20:25:03/);
  const result=app.requests[1].messages.find(m=>m.role==='tool');
  assert.equal(JSON.parse(result.content).zona,'America/Mexico_City');
  assert.equal(JSON.parse(result.content).mes,'diciembre');
  assert.equal(JSON.parse(result.content).anio,2026);
});

test('sin API: flujo de corrección de día, resolver AM/PM y guardar',async()=>{
  const app=harness([]);
  const reference=new Date(2099,11,13,11).toISOString();
  assert.match(await app.sendLocal('Ponme gym el martes, no, mejor el viernes a las 6',reference),/hora exacta.*gym.*viernes.*06:00 o a las 18:00/);
  assert.deepEqual([...app.state.chat.at(-1).agendaDraft.suggestedTimes],['06:00','18:00']);
  assert.match(await app.sendLocal('De la tarde',reference),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.sendLocal('Guardar',reference),/Agendé/);
  assert.equal(app.state.tasks[0].time,'18:00');
  assert.equal(new Date(app.state.tasks[0].date+'T12:00').getDay(),5);
});

test('sin API: habla, aclara el contacto y guarda sólo después de confirmar',async()=>{
  const app=harness([]);
  app.state.ai={};
  const reference=new Date(2099,11,14,11).toISOString();
  assert.match(await app.sendLocal('Recuérdame llamada con Ana mañana a las cinco de la tarde',reference),/varias personas/);
  assert.match(await app.sendLocal('opción 2',reference),/Guardamos/);
  assert.equal(app.state.tasks.length,0);
  assert.deepEqual(app.alarms,[]);
  assert.match(await app.sendLocal('Guardar',reference),/Agendé.*Ana Díaz/);
  assert.equal(app.state.tasks[0].personId,'b');
  assert.equal(app.state.tasks[0].time,'17:00');
  assert.deepEqual(app.alarms,['notify']);
  assert.equal(app.requests.length,0);
});

test('sin API: la hora ambigua se pregunta y confirmar no omite un conflicto',async()=>{
  const app=harness([]);
  const reference=new Date(2099,11,14,11).toISOString();
  app.state.tasks.push({id:'other',title:'Otra tarea',date:'2099-12-15',time:'20:00'});
  assert.match(await app.sendLocal('Recuérdame revisar la balanza mañana a las 8',reference),/hora exacta/);
  assert.match(await app.sendLocal('A las ocho de la noche',reference),/Guardamos/);
  assert.match(await app.sendLocal('Guardar',reference),/ya tienes/);
  assert.equal(app.state.tasks.length,1);
  assert.match(await app.sendLocal('Mantener horario',reference),/Agendé/);
  assert.equal(app.state.tasks.length,2);
});

test('sin API: no mueve una tarea hasta aclarar el nombre y confirmar; lo reabre',async()=>{
  const app=harness([]);
  const reference=new Date(2099,11,14,11).toISOString();
  app.state.tasks.push({id:'t',title:'Revisar pólizas',date:'2099-12-12',time:'17:00',completed:true,priority:'medium',repeat:'none',tags:[],notes:''});
  assert.match(await app.sendLocal('Pásalo para mañana a las 18:00',reference),/Qué tarea/);
  assert.match(await app.sendLocal('Revisar pólizas',reference),/Guardamos/);
  assert.equal(app.state.tasks[0].completed,true);
  assert.match(await app.sendLocal('Guardar',reference),/Volvió a quedar pendiente/);
  assert.equal(app.state.tasks[0].completed,false);
  assert.equal(app.state.tasks[0].date,'2099-12-15');
});

test('el chat persiste el borrador antes de responder y retoma el mismo al elegir el contacto',async()=>{
  const app=harness([
    [['crear_tarea',{title:'Revisar pólizas',date:'2099-12-11',personName:'Ana'}]],
    [['continuar_borrador',{time:'17:00'}]]
  ]);
  assert.match(await app.send('Recuérdame revisar las pólizas con Ana el 11 de diciembre de 2099'),/varias personas/);
  assert.deepEqual(app.writes,['chat']);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.send('opción 2'),/A qué hora/);
  assert.equal(app.requests.length,1);
  assert.equal(app.state.tasks.length,0);
  assert.match(await app.send('A las cinco de la tarde'),/con Ana Díaz/);
  assert.equal(app.state.tasks[0].personId,'b');
  assert.equal(app.state.tasks[0].title,'Revisar pólizas');
  assert.deepEqual(app.alarms,['notify']);
  assert.equal(app.state.chat.at(-1).agendaDraft,null);
});

test('un cambio con hora inválida no escribe en la agenda ni cancela una alarma',async()=>{
  const app=harness([[['actualizar_tarea',{id:'t',time:'99:00'}]]]);
  app.state.tasks.push({id:'t',title:'Revisar pólizas',date:'2099-12-11',time:'17:00',priority:'medium',repeat:'none',tags:[],notes:''});
  assert.match(await app.send('Cambia la hora'),/borrador/);
  assert.equal(app.state.tasks[0].time,'17:00');
  assert.deepEqual(app.writes,['chat']);
  assert.deepEqual(app.alarms,[]);
  assert.match(await app.send('cancela el borrador'),/Descarté/);
});

test('un turno en cola usa el momento de captura y no guarda un recordatorio que ya venció',async()=>{
  const app=harness([[['crear_tarea',{title:'Repasar',date:'2000-01-02',time:'17:00'}]]]);
  assert.match(await app.send('Recuérdame repasar mañana a las 5 pm',new Date(2000,0,1,22).toISOString()),/ya pasaron/);
  assert.match(app.requests[0].messages[0].content,/2000-01-01/);
  assert.deepEqual(app.writes,['chat']);
  assert.equal(app.state.tasks.length,0);
});

test('una hora ambigua queda pendiente aunque el proveedor haya propuesto una hora',async()=>{
  const app=harness([
    [['crear_tarea',{title:'Revisar pólizas',date:'2099-12-11',time:'08:00'}]],
    [['continuar_borrador',{time:'20:00'}]]
  ]);
  assert.match(await app.send('Recuérdame revisar las pólizas mañana a las ocho'),/hora exacta/);
  assert.deepEqual(app.writes,['chat']);
  assert.match(await app.send('A las ocho de la noche'),/20:00/);
});

test('un botón completa la fecha y otro la hora sin consultar de nuevo al modelo',async()=>{
  const app=harness([[['crear_tarea',{title:'Revisar pólizas'}]]]);
  assert.match(await app.send('Recuérdame revisar las pólizas'),/Para qué día.*Revisar pólizas/);
  const now=new Date();
  const date=reminders.localDateKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
  assert.match(await app.send('Mañana',now.toISOString(),{sourceId:'message-0',option:'date-'+date}),/hora/);
  assert.deepEqual(app.writes,['chat','chat']);
  assert.match(await app.send('A las 2 p. m.',now.toISOString(),{sourceId:'message-1',option:'time-14:00'}),/Agendé/);
  assert.equal(app.state.tasks[0].date,date);
  assert.equal(app.state.tasks[0].time,'14:00');
  assert.equal(app.requests.length,1);
});

test('un botón de una pregunta anterior no se aplica a otro borrador',async()=>{
  const app=harness([[['crear_tarea',{title:'Revisar pólizas'}]]]);
  await app.send('Recuérdame revisar las pólizas');
  assert.match(await app.send('Hoy',new Date().toISOString(),{sourceId:'otro-borrador',option:'date-'+reminders.localDateKey()}),/ya no está disponible/);
  assert.deepEqual(app.writes,['chat']);
  assert.equal(app.state.tasks.length,0);
});

test('el chat responde con contexto, sin afirmar que guardó un borrador',async()=>{
  const app=harness([]);
  const chat=contextAgenda(app);
  assert.match(await chat('¿Qué tareas tengo mañana?'),/^Encontré 2 tareas mañana\.\n\n• 10:00 — Pagar el internet\n• 12:00 — Llevar el carro/);
  assert.equal(await chat('¿Qué tareas tengo hoy?'),'No veo tareas hoy.');
  assert.match(await chat('Recuérdame revisar la balanza mañana a las 8'),/balanza.*mañana.*08:00 o a las 20:00/);
  const draftMessage=app.state.chat.at(-1);
  assert.equal(draftMessage.agendaDraft.missingField,'time');
  assert.match(await chat('¿En qué quedamos?'),/balanza.*08:00 o a las 20:00/);
  assert.equal(app.state.chat.at(-1).draftPromptSource,draftMessage.id);
  const ready=await chat('A las ocho de la noche');
  assert.match(ready,/Tengo listo el recordatorio de «revisar la balanza» para mañana a las 20:00\. ¿Guardamos/);
  assert.doesNotMatch(ready,/guardé|agendé/i);
  assert.ok(!app.writes.includes('agenda'));
  assert.match(await chat('Guardar'),/^Agendé «revisar la balanza» para mañana a las 20:00\.$/);
  assert.equal(app.requests.length,0);
});

test('IA integrada: la propuesta local pasa por borrador, sin llamar a la API configurada',async()=>{
  const {proposal}=await import('../src/language.js');
  let calls=0;
  const app=harness([],{interpret:async ctx=>{
    calls++;
    return proposal(JSON.stringify({accion:'crear',titulo:'revisar la balanza',dia:'mañana',hora:'17:00',persona:'',respuesta:''}),ctx);
  }});
  app.state.preferences.assistantMode='local';
  const when=new Date(2099,11,14,10).toISOString();
  const answer=await app.sendLocal('Para mañana a las 17:00 recuérdame revisar la balanza',when);
  assert.equal(calls,1,answer);
  assert.match(answer,/Guardamos/);
  assert.equal(app.state.chat[0].localOnly,true);
  assert.equal(app.state.chat[0].agendaDraft.local,true);
  assert.equal(app.state.tasks.length,0);
  await app.sendLocal('Guardar',when);
  assert.equal(app.state.tasks.length,1);
  assert.equal(app.state.tasks[0].date,'2099-12-15');
  assert.equal(app.state.tasks[0].time,'17:00');
  assert.equal(calls,1);
  assert.equal(app.requests.length,0);
});
