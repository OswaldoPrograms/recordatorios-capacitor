import test from 'node:test';
import assert from 'node:assert/strict';
import { ambiguousTimeChoices, draftSuggestions, prepareAgendaAction, resolveDraftSuggestion } from '../src/agenda-drafts.js';

const now=new Date(2026,11,10,16,30);
const people=[{id:'a',name:'Ana Pérez'},{id:'b',name:'Ana Díaz'}];
const context={tasks:[],people,now};
const draftFor=input=>prepareAgendaAction({action:'crear_tarea',input,requestId:'first',...context}).draft;

test('ofrece Hoy, Mañana, un selector y escritura para completar una fecha',()=>{
  const draft=draftFor({title:'Comprar café',time:'09:00'});
  const choices=draftSuggestions(draft,context);
  assert.deepEqual(choices.map(choice=>choice.label),['Hoy','Mañana','Elegir fecha','+ Escribir']);
  assert.deepEqual(choices[0].args,{date:'2026-12-10',aclarar:'time'});
  assert.deepEqual(choices[1].args,{date:'2026-12-11'});
  assert.equal(resolveDraftSuggestion(draft,'pick-date','2026-12-09',context),null);
  assert.deepEqual(resolveDraftSuggestion(draft,'pick-date','2026-12-15',context).args,{date:'2026-12-15'});
});

test('ofrece solo horas futuras y sugiere las dos interpretaciones de una hora ambigua',()=>{
  const today=draftFor({title:'Comprar café',date:'2026-12-10'});
  assert.deepEqual(draftSuggestions(today,context).map(choice=>choice.args?.time),['18:00',undefined]);
  assert.deepEqual(ambiguousTimeChoices('A las ocho'),['08:00','20:00']);
  assert.deepEqual(ambiguousTimeChoices('A las 8:30'),['08:30','20:30']);
  assert.deepEqual(ambiguousTimeChoices('A las 8 p. m.'),[]);
  const tomorrow={...today,args:{...today.args,date:'2026-12-11'},suggestedTimes:['08:00','20:00']};
  assert.deepEqual(draftSuggestions(tomorrow,context).map(choice=>choice.args?.time),['08:00','20:00',undefined]);
});

test('los botones de contacto mantienen el número estable aunque se elimine una coincidencia',()=>{
  const draft=draftFor({title:'Comprar café con Ana',personName:'Ana'});
  const fewer={...context,people:people.slice(1)};
  assert.equal(resolveDraftSuggestion(draft,'person-1',undefined,fewer),null);
  assert.deepEqual(resolveDraftSuggestion(draft,'person-2',undefined,fewer).args,{personChoice:2});
  assert.deepEqual(resolveDraftSuggestion(draft,'unassigned',undefined,fewer).args,{personName:''});
  assert.equal(resolveDraftSuggestion(draft,'write',undefined,context),null);
});
