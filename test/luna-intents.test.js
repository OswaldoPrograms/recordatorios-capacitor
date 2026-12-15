import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, dataset, evaluate, pack, train, unpack } from '../scripts/train-luna-intents.mjs';
import { challengeGroups, evaluateChallenge } from '../scripts/evaluate-luna-chat.mjs';
import { normalizedText } from '../src/luna-intents-runtime.js';
import { normalizeLocalChat } from '../src/local-clarifications.js';

const { net, report } = train();
const baseline = train([],{expanded:false}).net;

test('training, threshold calibration and evaluation use distinct phrases', () => {
  const seen = new Set();
  for (const split of ['train', 'validation', 'test']) {
    const current = new Set(dataset(split).map(({ text }) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')));
    for (const phrase of current) assert.ok(!seen.has(phrase), `Cross-split overlap: ${phrase}`);
    for (const phrase of current) seen.add(phrase);
  }
  assert.ok(report.test.topCorrect > report.untrainedTopCorrect);
  assert.equal(report.test.wrongWrites, 0);
  assert.ok(report.test.correct/report.test.accepted>=0.97);
  assert.ok(report.test.correct / report.test.total >= 0.75);
  assert.ok(report.test.correct >= evaluate(baseline,dataset('test')).correct);
});

test('el entrenamiento de chat mejora con frases reservadas, sin proponer cambios equivocados',()=>{
  const key=s=>normalizedText(normalizeLocalChat(s));
  const seen=new Set(['train','validation','test'].flatMap(split=>dataset(split).map(row=>key(row.text))));
  for(const phrase of Object.values(challengeGroups).flat())assert.ok(!seen.has(key(phrase)),`Caso ya visto: ${phrase}`);
  const old=evaluateChallenge(baseline), current=evaluateChallenge(net);
  assert.equal(current.total,90);
  assert.equal(current.wrongWrites,0);
  assert.ok(current.correct>=old.correct+10);
});

test('training produces a compact, reproducible model that can be saved and loaded', () => {
  const bytes = pack(net);
  assert.ok(bytes.length < 80 * 1024);
  assert.deepEqual(pack(train().net), bytes);
  assert.deepEqual(readFileSync(new URL('../src/luna-intents.bin',import.meta.url)),bytes);
  const loaded = unpack(bytes);
  for (const [phrase, expected] of [
    ['Recuérdame revisar las pólizas mañana', 'crear'],
    ['Reagenda lo de mi contador para el viernes', 'reagendar'],
    ['¿Qué tareas tengo mañana?', 'consultar'],
    ['Busca la nota del cierre contable', 'buscar_nota'],
    ['No cambies la cita del dentista', 'no_actuar'],
    ['Lo del dentista para mañana', 'aclarar'],
    ['', 'aclarar']
  ]) assert.equal(classify(loaded, phrase).intent, expected, phrase);
  assert.throws(() => unpack(Buffer.from('LUNAINT1')), /inválido/);
});

test('a quoted, negated or conditional request is not recommended as a write', () => {
  for (const phrase of [
    'Mi contador dijo: reagenda la cita para el martes',
    '«Recuérdame enviar la factura mañana» fue lo que dijo Ana',
    'Si llueve, pásalo al viernes',
    'No muevas la cita del dentista',
    'Quizá mueve mi consulta al lunes'
  ]) assert.ok(!['crear', 'reagendar'].includes(classify(net, phrase).intent), phrase);
});

test('you can teach new expressions without replacing the evaluation set', () => {
  const text = 'Luna, ponme revisar la balanza el jueves';
  const custom = train([{ text, intent: 'crear' }]);
  assert.equal(custom.report.training, report.training + 1);
  assert.equal(custom.report.test.total, report.test.total);
  assert.notDeepEqual(pack(custom.net), pack(net));
  assert.throws(() => train([{ text, intent: 'cualquier_cosa' }]), /inválido/);
  assert.throws(() => train([{ text: dataset('test')[0].text, intent: 'crear' }]), /reservado/);
  assert.throws(() => train([{ text, intent: 'crear' }, { text, intent: 'reagendar' }]), /conflicto/);
});
