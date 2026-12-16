import test from 'node:test';
import assert from 'node:assert/strict';
import {trustedBatch,rememberAccepted,resetTrust} from '../src/connect.js';
const task={id:'99999999-1111-1111-1111-222222222222',date:'2099-06-12',time:'09:00',title:'Revisar balance',notes:''};
const inbox=JSON.stringify({format:'luna-inbox/1',tasks:[task,task,{...task,date:'2000-01-01'}]});
function local(){
  const data=new Map();
  return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
test('la bandeja requiere vinculación y autorización separadas',()=>{
  const db=local();
  assert.deepEqual(trustedBatch(inbox,[],db),[]);
  db.setItem('connect.sync.enabled','yes');
  assert.deepEqual(trustedBatch(inbox,[],db),[]);
  db.setItem('connect.auto.v1','yes');
  assert.equal(trustedBatch(inbox,[],db).length,1);
  resetTrust(db);
  assert.deepEqual(trustedBatch(inbox,[],db),[]);
});
test('la confianza no acepta archivos ni reinserta tareas ya aceptadas',()=>{
  const db=local();db.setItem('connect.sync.enabled','yes');db.setItem('connect.auto.v1','yes');
  assert.throws(()=>trustedBatch(inbox.replace('luna-inbox','luna-connect'),[],db));
  const items=trustedBatch(inbox,[],db);
  assert.equal(items.length,1);
  assert.deepEqual(trustedBatch(inbox,items,db),[]);
  rememberAccepted(items,db);
  assert.deepEqual(trustedBatch(inbox,[],db),[]);
});
