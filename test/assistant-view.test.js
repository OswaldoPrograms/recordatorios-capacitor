import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaOverview, draftSummary, makeTaskReceipt, taskClashes, undoTaskChange } from '../src/assistant-view.js';
import { draftSuggestions, prepareAgendaAction, resolveDraftSuggestion } from '../src/agenda-drafts.js';
import { filterReminders } from '../src/reminders.js';
import { searchNotes } from '../src/notes.js';

const now=new Date(2026,11,10,10,0);
const task={id:'saved',title:'Revisar pólizas',date:'2026-12-11',time:'17:00',notes:'',tags:[],priority:'medium',repeat:'none',personId:'a'};

test('el inicio cuenta pendientes de hoy y vencidos por separado',()=>{
  const tasks=[{...task,date:'2026-12-10'},{...task,id:'b',date:'2026-12-09'},{...task,id:'c',date:'2026-12-09',completed:true},task];
  assert.deepEqual(agendaOverview(tasks,now),{today:1,overdue:1});
  assert.deepEqual(filterReminders(tasks,'overdue','','2026-12-10').map(item=>item.id),['b']);
});

test('la tarjeta muestra los datos conservados y no muestra como confirmada una hora ambigua',()=>{
  const draft={action:'actualizar_tarea',args:{id:task.id,date:'2026-12-12'},missingField:'time'};
  const summary=draftSummary(draft,{tasks:[task],people:[{id:'a',name:'Ana'}]});
  assert.equal(summary.title,task.title);
  assert.deepEqual(summary.rows[1],['Hora','Por definir']);
  assert.deepEqual(summary.rows[2],['Persona','Ana']);
});

test('una coincidencia de horario pide confirmación y ofrece opciones próximas que no chocan',()=>{
  const context={tasks:[task,{...task,id:'other',time:'16:00'}],people:[],now};
  const propose=(input,previousDraft)=>prepareAgendaAction({action:'crear_tarea',requestId:'request',input,previousDraft,...context});
  const {draft}=propose({title:'Enviar reporte',date:task.date,time:task.time});
  assert.match(draft.question,/Revisar pólizas/);
  const choices=draftSuggestions(draft,context);
  assert.equal(choices[0].id,'keep-time');
  assert.ok(choices.some(choice=>choice.args?.time==='18:00'));
  assert.ok(!choices.some(choice=>choice.args?.time==='16:00'));
  assert.ok(propose({confirmSchedule:'2026-12-10T17:00'},draft).draft);
  const kept=resolveDraftSuggestion(draft,'keep-time',undefined,context);
  assert.equal(propose(kept.args,draft).item.time,'17:00');
  assert.deepEqual(taskClashes([{...task,completed:true},task],task),[]);
});

test('deshacer restaura una edición o elimina una creación solo si nada cambió después',()=>{
  const after={...task,time:'18:00',tags:['ejemplo']};
  const edited=makeTaskReceipt(after,task);
  assert.deepEqual(undoTaskChange([after],edited),[task]);
  assert.deepEqual(undoTaskChange([after],makeTaskReceipt(after,null)),[]);
  assert.equal(undoTaskChange([{...after,completed:true}],edited),null);
  after.tags.push('otra');
  assert.equal(undoTaskChange([after],edited),null);
  assert.equal(undoTaskChange([{...task,tags:['ejemplo'],time:'18:00'}],{...edited,undone:true}),null);
});

test('las notas devuelven el fragmento relevante aunque la coincidencia esté al final',()=>{
  const [note]=searchNotes([{id:'n',title:'Cierre',content:'Texto largo. '.repeat(120)+'El saldo de conciliación es correcto.'}],'conciliacion');
  assert.match(note.excerpt,/saldo de conciliación/);
  assert.match(note.content,/saldo de conciliación/);
  assert.equal(note.contentTruncated,true);
});
