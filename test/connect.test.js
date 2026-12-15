import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewTransfer,readInbox} from '../src/connect.js';
const task={id:'17df512e-5ccb-4aeb-8ab3-f691c0d42427',title:' Revisar balanza ',date:'2027-01-18',time:'18:30',notes:'Clase',priority:'high',completed:true,personId:'123'};
const now=new Date(2026,11,15);
const parse=(tasks,existing=[])=>reviewTransfer(JSON.stringify({format:'luna-connect/1',tasks}),existing,now);
test('Connect: sólo importa los campos permitidos',()=>{
  const [{item,issue}]=parse([task]);assert.equal(issue,'');
  assert.equal(item.title,'Revisar balanza');assert.equal(item.completed,false);assert.equal(item.priority,'medium');assert.equal(item.personId,'');
  assert.ok(parse([task],[{...item,title:'Editado'}])[0].issue);
  assert.ok(parse([task,{...task,id:crypto.randomUUID()}])[1].issue);
});
test('Connect: rechaza respaldos, lotes grandes y campos inválidos',()=>{
  assert.throws(()=>reviewTransfer('{"tasks":[]}',[]));assert.throws(()=>parse(Array(51).fill(task)));
  assert.throws(()=>parse([{...task,title:'z'.repeat(101)}]));
  for(const override of [{date:'2026-02-31'},{date:'2025-12-01'},{time:'25:00'}])assert.ok(parse([{...task,...override}])[0].issue);
});
test('Connect: una bandeja vacía no se confunde con una página de login',()=>{
  assert.deepEqual(readInbox('{"format":"luna-inbox/1","tasks":[]}',[],now),[]);
  for(const text of ['<html>', '{}', '{"format":"luna-connect/1","tasks":[]}'])assert.throws(()=>readInbox(text,[],now));
});
test('Connect: omite vencidas, confirmadas y duplicadas entre lotes sin modificar la agenda',()=>{
  const tasks=Array.from({length:60},(_,i)=>({...task,id:crypto.randomUUID(),title:'Clase '+i}));
  const existing=[{...task,id:'connect-'+tasks[1].id}];
  const text=JSON.stringify({format:'luna-inbox/1',tasks:[...tasks,tasks[0],{...tasks[0],id:crypto.randomUUID()},{...task,date:'2025-01-01'}]});
  assert.deepEqual(readInbox(text,existing,now).map(t=>t.title),tasks.filter((_,i)=>i!==1).map(t=>t.title));
  assert.equal(existing.length,1);
});
