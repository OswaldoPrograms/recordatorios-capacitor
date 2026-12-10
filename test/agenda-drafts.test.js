import test from 'node:test';
import assert from 'node:assert/strict';
import { latestAgendaDraft, prepareAgendaAction } from '../src/agenda-drafts.js';
import { validateReminder } from '../src/reminders.js';
import { createWebStorage } from '../src/storage.js';
import { normalizeChat } from '../src/chat-queue.js';

const now=new Date(2026,11,10,10,30);
const people=[{id:'p1',name:'Ana Pérez'},{id:'p2',name:'Ana Díaz'},{id:'p3',name:'Ana Pérez'}];
const task={id:'original',title:'Revisar pólizas',date:'2026-12-11',time:'17:00',notes:'',tags:[],priority:'medium',repeat:'none',personId:'p1',completed:false};
const propose=(input={},options={})=>prepareAgendaAction({
  action:'crear_tarea',requestId:'message-1',tasks:[],people,now,input,...options
});

test('rechaza fechas inexistentes, horas no válidas y una cita pasada incluso con identificador',()=>{
  for(const date of ['2026-02-29','2026-04-31','2026-13-01','11/12/2026']){
    assert.equal(validateReminder({...task,date},now),'La fecha no es válida.');
  }
  for(const time of ['24:00','17:60','99:00','5:00','17:00:00']){
    assert.equal(validateReminder({...task,time},now),'La hora no es válida.');
  }
  assert.equal(validateReminder({...task,date:'2026-12-10',time:'10:30'},now),'Elige una fecha y hora futuras.');
  assert.equal(validateReminder({...task,date:'2028-02-29'},now),'');
});

test('una edición inválida no toca la tarea; sí se pueden editar títulos de tareas vencidas',()=>{
  const overdue=Object.freeze({...task,date:'2026-12-09'});
  const edit=(args)=>propose({id:overdue.id,...args},{action:'actualizar_tarea',tasks:[overdue]});
  assert.match(edit({time:'99:00'}).draft.question,/hora/);
  assert.match(edit({date:'2026-12-08'}).draft.question,/ya pasaron/);
  assert.equal(overdue.time,'17:00');
  assert.equal(edit({title:'Pólizas de diciembre'}).item.date,'2026-12-09');
  assert.equal(edit({date:'2026-12-12'}).item.personId,'p1');
});

test('una reprogramación ambigua no usa la hora anterior ni ejecuta al corregir otro dato',()=>{
  const options={action:'actualizar_tarea',tasks:[task]};
  const {draft}=propose({id:task.id,date:'2026-12-12',aclarar:'time'},options);
  assert.equal(draft.unresolved,'time');
  const stillPending=propose({title:'Cierre'},{...options,previousDraft:draft});
  assert.equal(stillPending.draft.unresolved,'time');
  const {item}=propose({time:'18:00'},{...options,previousDraft:stillPending.draft});
  assert.equal(item.title,'Cierre');
  assert.equal(item.date,'2026-12-12');
  assert.equal(item.time,'18:00');
});

test('resuelve homónimos con la posición del borrador y conserva la elección si falta la hora',()=>{
  const {draft}=propose({title:task.title,date:task.date,personName:'Ana Pérez'});
  assert.deepEqual(draft.candidateIds,['p1','p3']);
  assert.match(draft.question,/2\. Ana Pérez/);
  const choice=propose({personChoice:2},{previousDraft:draft,requestId:'message-2'});
  assert.equal(choice.draft.selectedPersonId,'p3');
  const {item}=propose({time:'17:00'},{previousDraft:choice.draft,requestId:'message-3'});
  assert.equal(item.id,'message-1');
  assert.equal(item.personId,'p3');
  assert.equal(item.title,task.title);
});

test('un contacto desconocido o eliminado no se sustituye ni se desasigna automáticamente',()=>{
  const request={title:task.title,date:task.date,time:task.time,personName:'Carla'};
  assert.match(propose(request).draft.question,/No encontré/);
  assert.match(propose({...request,personName:'mi'},{people:people.slice(0,1)}).draft.question,/No encontré/);
  const multiple=propose({...request,personName:'Ana'}).draft;
  const removed=propose({personChoice:1},{previousDraft:multiple,people:people.slice(1)}).draft;
  assert.ok(propose({time:'18:00'},{previousDraft:removed,people:people.slice(1)}).draft);
  assert.equal(propose({personName:''},{previousDraft:multiple}).item.personId,'');
});

test('para editar una persona la app exige resolver la identidad antes de aplicar cambios',()=>{
  const options={action:'actualizar_persona'};
  const {draft}=propose({personName:'Ana Pérez',phone:'123' },options);
  assert.deepEqual(draft.candidateIds,['p1','p3']);
  const {person}=propose({personChoice:2},{...options,previousDraft:draft});
  assert.equal(person.id,'p3');
  assert.equal(person.phone,'123');
  assert.equal(people[2].phone,undefined);
  assert.match(propose({personName:'Ana Díaz',birthday:'2026-02-30'},options).draft.question,/cumpleaños/);
});

test('el borrador persiste al reabrir y no reaparece tras descartarlo',async()=>{
  const values=new Map();
  const local={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  const keys={tasks:'tasks',people:'people',notes:'notes',chat:'chat',ai:'ai',preferences:'preferences'};
  const {draft}=propose({title:'Revisar pólizas'});
  const saved=[{id:'message-1',role:'user',content:'Recuérdame revisar pólizas',status:'sending',agendaDraft:draft}];
  await createWebStorage(keys,local).saveChat(saved);
  const {chat}=await createWebStorage(keys,local).loadAll();
  const reopened=normalizeChat(chat);
  assert.equal(reopened[0].status,'pending');
  assert.deepEqual(latestAgendaDraft(reopened,'message-1'),draft);
  const cancelled=[...reopened,{id:'message-2',role:'user',agendaDraft:null},{id:'message-3',role:'user'}];
  assert.equal(latestAgendaDraft(cancelled,'message-3'),null);
  assert.equal(latestAgendaDraft([], 'message-3'),null);
});

test('reintentar una creación ya guardada no duplica la tarea',()=>{
  const original=propose({title:task.title}).draft;
  const saved={...task,id:original.requestId};
  assert.equal(propose({date:task.date,time:task.time},{tasks:[saved],previousDraft:original}).alreadySaved,saved);
});
