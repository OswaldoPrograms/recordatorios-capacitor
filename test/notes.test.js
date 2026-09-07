import test from 'node:test';
import assert from 'node:assert/strict';
import { searchNotes } from '../src/notes.js';

const notes=[
  {id:'1',title:'Apuntes de contabilidad',content:'Repasar el estado de situación financiera.',updatedAt:'2026-09-01T10:00:00Z'},
  {id:'2',title:'Compras',content:'Comprar café y azúcar.',updatedAt:'2026-09-03T10:00:00Z'},
  {id:'3',title:'Universidad',content:'Preparar exposición de costos históricos.',updatedAt:'2026-09-02T10:00:00Z'}
];

test('busca notas por título y contenido sin depender de acentos',()=>{
  assert.equal(searchNotes(notes,'contabilidad')[0].id,'1');
  assert.equal(searchNotes(notes,'exposicion costos')[0].id,'3');
});

test('devuelve primero las notas recientes cuando no hay términos',()=>{
  assert.deepEqual(searchNotes(notes,'mis notas').map(note=>note.id),['2','3','1']);
});

test('limita contenido largo entregado a la IA',()=>{
  const [result]=searchNotes([{id:'4',title:'Larga',content:'x'.repeat(1400),updatedAt:''}],'larga');
  assert.equal(result.content.length,1200);
  assert.equal(result.contentTruncated,true);
});
