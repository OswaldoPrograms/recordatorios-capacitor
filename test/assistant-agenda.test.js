import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as drafts from '../src/agenda-drafts.js';
import * as reminders from '../src/reminders.js';
import * as assistantView from '../src/assistant-view.js';
import { searchNotes } from '../src/notes.js';

// Run the production tool definitions and chat loop without the Android DOM or a live AI provider.
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const agentSource=source.slice(source.indexOf('const tools=['),source.indexOf('function addMessage('));
function harness(replies) {
  const state={tasks:[],notes:[],people:[{id:'a',name:'Ana Pérez'},{id:'b',name:'Ana Díaz'}],chat:[],
    ai:{key:'test',model:'test',endpoint:'https://example.invalid'},preferences:{}};
  const requests=[],writes=[],alarms=[];
  const agent=runInNewContext(agentSource+'\nagent',{
    ...drafts,...reminders,...assistantView,searchNotes,state,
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
  const send=async(content,createdAt=new Date().toISOString(),draftReply)=>{
    const message={id:'message-'+state.chat.length,role:'user',content,createdAt,draftReply};
    state.chat.push(message);
    return agent([{role:'user',content}],message);
  };
  return {state,requests,writes,alarms,send};
}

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
  assert.match(await app.send('Recuérdame revisar las pólizas'),/fecha/);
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
