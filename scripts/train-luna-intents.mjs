import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LABELS, INPUT, HIDDEN, normalizedText, features, forward, classify, unpack } from '../src/luna-intents-runtime.js';

export { LABELS, classify, unpack };
const PEOPLE = ['el contador', 'mi hermano', 'la doctora', 'mi vecina', 'la proveedora'];
const TASKS = ['llamar a {p}', 'revisar las pólizas', 'entregar el reporte', 'pagar la luz', 'llevar las facturas', 'visitar a {p}'];
const TIMES = ['mañana', 'el viernes', 'hoy a las cinco', 'el lunes por la tarde', 'pasado mañana'];
const QUERIES = ['cierre contable', 'saldo de clientes', 'la junta', 'proveedores', 'el presupuesto'];

const EXTRA_TRAIN = {
  crear: ['acuerdame {a} para {t}', 'me anotas {a}', 'me puedes agendar {a} {t}', 're cuerda me {a} {t}',
    'oye luna recuerda {a} para {t}', 'por favor ponme {a} para {t}', 'pon {a} a las siete', 'agrega una tarea para {a}',
    'anótame lo de {p} para {t}', 'prográmame una cita con {p} {t}', 'recuérdame esto', 'registra {a}', 'que no se me olvide {a}',
    'hay que agendar {a} {t}', 'recuérdame {t} con {p}', 'añádeme {a} en pendientes para {t}', 'apúntame {a} {t}',
    'podrías agendar {a} {t}', 'me pones un recordatorio para {a} {t}', 'calendariza {a} {t}', 'crea el recordatorio de {a}',
    'quiero que me recuerdes {a} {t}', 'recuérdame una llamada con {p} {t}', 'recuerda que debo {a} {t}', 'ponme nueva cita con {p} {t}'],
  reagendar: ['pásalo a {t}', 'pasa {a} al lunes', 'hazlo para otro día', 'mueve la cita con {p} a {t}', 'pásame lo de {p} para {t}',
    'cámbialo de día', 'reagendalo', 're agenda la cita de {p} {t}', 'recorre {a} hasta {t}', 'atrasa {a} a {t}',
    'déjalo para {t}', 'quiero recorrer el compromiso con {p}', 'vuelve a agendar {a} para {t}', 'me cambias lo de {p} a {t}',
    'pospón el pendiente de {a} para {t}', 'mueve {a} de horario', 'podrías reprogramar lo de {p}', 'aplaza {a}'],
  consultar: ['¿me recuerdas qué tengo {t}?', 'recuérdame qué tareas tengo {t}', 'qué tengo que hacer {t}', 'qué recordatorios tengo esta semana',
    'dame tareas de {t}', 'dame los recordatorios de {t}', 'dime solo a qué hora está lo de {p}', 'qué quedó pendiente con {p}',
    'no cambies nada, solo dime a qué hora está lo de {p}', 'cuántas tareas terminé', 'qué actividades tengo {t}', 'mis tareas para {t}',
    'a qué hora tengo la cita con {p}', 'revisemos el calendario de {t}', 'lista los recordatorios completados', 'checa qué pendientes tengo {t}',
    'qué tengo para {t}', 'me dices si tengo tareas de {t}', 'tareas de hoy', 'pendientes de la semana', 'muestra la agenda de {t}',
    'no me muevas nada sólo dime qué pendientes tengo {t}', 'luna nomás dime a qué hora es la cita con {p}', 'a qué hora está lo de {p}'],
  buscar_nota: ['buscame apuntes sobre {q}', 'checa si en mis notas viene {q}', 'busca la no ta sobre {q}', 'dime qué dicen mis apuntes sobre {q}',
    'enséñame la nota de {q}', 've si escribí {q} en una nota', 'leanme las notas sobre {q}', 'busca notas de {q}',
    'búscame la nota que habla de {q}', 'revisa las notas sobre {q}', 'muéstrame mis últimas notas', 'dame mis notas recientes',
    'en mis notas busca {q}', 'apuntes de {q}', 'muestra la nota de {q}', 'abre la nota de {q}'],
  no_actuar: ['no vayas a meter {a} a la agenda', 'no me crees la tarea de {a}', 'mejor déjalo como está', 'ya no anotes nada',
    'mi compañera me dijo cambia lo de {p}', 'me dijeron que apuntara {a}', 'si puedo, luego te confirmo lo de {p}',
    'si llueve, mueve lo de {p}', 'para qué sirve reagendar', 'qué diferencia hay entre notas y tareas', 'buen día luna', 'va gracias',
    'solo estaba pensando en {a}', 'te estaba platicando de {p}', 'es un ejemplo: agéndame {a}', 'qué bueno que me acordé de {a}',
    'no guardes todavía, faltan datos', 'escribí la palabra recordatorio en el mensaje', 'crea una nota sobre {q}', 'corrige el nombre de {p}',
    'borra lo de {p}', 'marca como terminada la tarea de {a}', 'mi hermano quiere {a} {t}', 'mira cómo quedó {q}']
};
const MORE_PEOPLE = ['Ana', 'Sofía', 'Luis', 'mi mamá', 'la gerente', 'mi tía', 'el dentista', 'la profe', 'el chofer', 'mi socio', 'recepción', 'el técnico'];
const MORE_TASKS = ['revisar la balanza', 'enviar la declaración', 'conciliar la cuenta', 'armar el presupuesto', 'recoger el paquete',
  'llevar el coche al taller', 'hacer el inventario', 'ir a la farmacia', 'cambiar el filtro', 'pagar el agua', 'revisar los recibos',
  'entregar la tarea de inglés', 'mandar un correo a {p}', 'hacer la compra', 'ir a la biblioteca', 'ensayar la exposición',
  'preparar el examen', 'depositar la renta', 'sacar copias', 'llamar a {p}', 'recoger a {p}', 'llevar mi computadora',
  'imprimir los comprobantes', 'actualizar el archivo de clientes', 'revisar el Excel', 'comprar café', 'llevar la constancia'];
const MORE_TIMES = ['hoy', 'hoy a las 18:00', 'mañana en la tarde', 'el martes a las cuatro de la tarde', 'en 15 minutos', 'en un rato',
  'pasado mañana a las 10 am', 'para el próximo lunes', 'dentro de una hora', 'el sábado después de comer', 'esta semana', 'el 16 de mayo'];
const MORE_QUERIES = ['la práctica de Excel', 'la receta de pan', 'impuestos', 'las compras', 'la contraseña del wifi de prueba',
  'ideas para el proyecto', 'facturas duplicadas', 'ajustes de fin de mes', 'gastos de la casa', 'IVA', 'pago del agua', 'la revisión del coche'];

// Training-only scenario families. Do not turn a short response into an independent action:
// the draft subsystem, not the classifier, knows what "sí" or "a las 7 pm" answers.
const CHAT_TRAIN = {
  crear: ['luna ponme en la agenda {a} {t}', 'acuérdame q toca {a} {t}', 'agndame {a} mñn a ls 7pm',
    'recuerdame q tengo q {a} {t}', 'necesito que programes {a} {t}', 'oye pon un aviso para {a} {t}',
    'apuntame el pendiente de {a} {t}', 'porfa agenda {a} {t}', 'ponme {a} en pendientes {t}',
    'recuerdame lo de {p} xfa al rato', 'anotame una cita para {a} {t}', 'crea un recordatorio para {a} {t}',
    'regístrame {a} {t}', 'pon {a} a las ocho porfa', 'agéndame {t} {a}', 'avísame de {a} {t}'],
  reagendar: ['reagenda el aviso de {a} {t}', 're agenda la cita de {p} para {t}', 'aplázame el recordatorio de {a} {t}',
    'muévelo de esta semana a {t}', 'mueve primero la cita de {p} {t}', 'pasa mi aviso de {a} a {t}',
    'corre lo de {a} para {t}', 'retrasa lo de {p} hasta {t}', 'reprograma el que tengo para {a} {t}',
    'cámbiame a {t} la cita con {p}', 'quiero reprogramar lo que tengo para {a} {t}', 'pospón porfa lo de {p} hasta {t}',
    'aplázalo hasta {t}', 'muévelo para {t}', 'cámbiamelo a {t}', 'pásalo para {t}', 'reagéndame la cita con {p} {t}',
    'quiero mover el que tengo con {p} {t}', 'pospón lo de {a} {t}', 'retrasa mi cita para {a} {t}',
    'reagenda lo de {a} {t}', 'mueve porfa {a} {t}', 'aplaza lo de {a} hasta {t}', 'cámbiame la cita con {p} {t}',
    'reagenda la reunión con {p} {t}', 'recórrelo a {t}'],
  consultar: ['qué cita tengo guardada {t}', 'q pendientes hay {t}', 'qué tenía anotado en el calendario {t}',
    'como va mi agenda {t}', 'tengo alguna cita registrada {t}', 'sin cambiar nada dime qué agenda tengo {t}',
    'no me anotes nada solo dime qué tengo que hacer {t}', 'mostrame mis citas {t}', 'checa el calendario {t}',
    'cuántos pendientes me quedan {t}', 'cuándo quedó mi cita con {p}', 'cuáles eran mis recados {t}',
    'cuántas tareas quedan con {p}', 'dime si tengo algún aviso anotado {t}', 'a ver que anoté en la agenda {t}',
    'lista las citas agendadas {t}', 'dime cuál es mi primer recordatorio {t}'],
  buscar_nota: ['halla las anotaciones de {q}', 'rastrea {q} en mis apuntes', 'qué dejé escrito sobre {q} en mis notas',
    'trae el apunte donde escribí {q}', 'averigua en mis anotaciones si sale {q}', 'porfa abre el apunte acerca de {q}',
    'qué apunté en la nota sobre {q}', 'encuntra mis notas de {q}', 'quiero ver lo que anoté de {q}',
    'en cuál nota mencioné {q}', 'leeeme la nota sobre {q}', 'abre el apunte que menciona {q}',
    'busca solo en mis apuntes el dato de {q}', 'en mis notas fíjate si mencioné {q}'],
  no_actuar: ['me pidieron que agendara {a} {t} y te lo cuento', 'no hagas el aviso de {a} todavía',
    'es una cita textual: ponme {a} {t}', 'estoy pensando si mover lo de {p} a {t}', 'si se confirma después vemos lo de {p}',
    'no voy a ir con {p} {t}', 'no muevas lo de {p} hasta que diga', 'voy a {a} {t} solo para que sepas',
    '{t} a las cinco de la tarde', 'sí, la hora está bien', 'la otra opción', 'no, esa persona no', 'a las 7 pm',
    'no a las 6, mejor a las 7', 'sí es mi {p}', 'solo {p}', 'lo de {a} {t}', 'ya quedó lo de {a}',
    'entonces está bien', 'pasado mañana a las 8', 'es la primera', 'no se va a hacer lo de {p}']
};
const CHAT_TIMES=['el 7 de este mes','el día siguiente','dentro de doce días','para el último lunes','el próximo jueves a las tres',
  'mñn a ls 6','después de las 20:30','al rato','el otro mes','el 30 de febrero','en 45 min','al mediodía','el día que sigue',
  'el 06/02/2028','hace dos fines de semana','la semana antepasada','hoy como a las 8','el 29 de febrero'];
const CHAT_TASKS=['llevar el recibo del gas','limpiar el ventilador','buscar la credencial','cancelar la suscripción al curso',
  'pedir una cotización de pintura','subir la práctica de costos','llevar el comprobante al banco','comprar tierra para las plantas',
  'lavar el uniforme','cambiar los focos','enviar el inventario de la ferretería','recoger el pastel para {p}',
  'doblar la ropa','devolver un libro','sacar el carro del estacionamiento','cortar las ramas','preparar la mochila',
  'revisar saldos de proveedores','pagar el teléfono','tirar las botellas de vidrio','ajustar la puerta del garaje'];
const CHAT_PEOPLE=['Nora','Mara','Alicia','Omar','Irene','mi abuelo','mi prima','el del taller','la bibliotecaria','el jardinero','la asesora','mi casera'];
const CHAT_QUERIES=['las medidas del mueble','la talla del uniforme','la idea del cuento','el ticket del teatro','cajas de tornillos',
  'el presupuesto de electricidad','la lista de equipaje','el tono del vestido','la agenda del simposio','el inventario de brochas',
  'los consejos del vivero','el curso de fotografía','acordes de la canción','papel para croquis','los horarios de la tintorería'];

// Each row is a distinct wording family. Families are split before substitutions.
const CORPUS = {
  crear: {
    train: ['recuérdame {a} {t}', 'agéndame {a} {t}', 'apunta {a} para {t}', 'ponme un recordatorio para {a} {t}',
      'crea una tarea: {a}', 'anota que debo {a} {t}', 'avísame {t} que tengo que {a}', 'porfa recuérdame {a}', 'quiero agendar {a}',
      'puedes poner una tarea para {a}', 'programa que tengo que {a}', 'registra una nueva tarea de {a}', 'añade un pendiente para {a}'],
    validation: ['haz un recordatorio nuevo: {a} {t}', 'necesito que me recuerdes {a} {t}'],
    test: ['programa un recordatorio: {a} {t}', 'puedes anotarme {a} para {t}', 'agrega {a} a mi agenda {t}']
  },
  reagendar: {
    train: ['reagenda {a} para {t}', 'mueve lo de {p} a {t}', 'pásame {a} para {t}', 'cambia la fecha del recordatorio a {t}',
      'pospón la tarea de {a}', 'cambia la hora de {a}', 'reprograma lo de {p}', 'hay que mover {a} a {t}', 'pasa la tarea al viernes',
      'quiero cambiar el día de {a}', 'retrasa lo de {p} hasta {t}', 'mueve el recordatorio que ya tenía a {t}', 'reagenda para {t} lo de {p}'],
    validation: ['aplaza la tarea de {a} hasta {t}', 'muéveme lo de {p} para {t}'],
    test: ['cámbiame lo de {p} para {t}', 'quiero posponer {a} a {t}', 'reagéndalo para {t}']
  },
  consultar: {
    train: ['qué tengo pendiente {t}', 'dime qué tareas tengo {t}', 'muéstrame la agenda de {t}', 'cuáles son mis recordatorios',
      'qué hay en el calendario {t}', 'lista mis tareas pendientes', 'tengo algo agendado con {p}', 'qué toca hacer {t}',
      'qué pendientes tengo esta semana', 'tengo algún recordatorio {t}', 'a ver mis pendientes', 'hay algo en mi agenda {t}',
      'qué me falta hacer {t}', 'revisa qué tareas tengo con {p}', 'dame mis pendientes {t}'],
    validation: ['enséñame mis tareas de {t}', 'me puedes decir qué tengo en la agenda'],
    test: ['hay recordatorios para {t}', 'qué me toca {t}', 'repasa mis pendientes con {p}']
  },
  buscar_nota: {
    train: ['busca la nota de {q}', 'encuentra mis notas sobre {q}', 'qué anoté sobre {q}', 'lee la nota del {q}',
      'busca en mis apuntes {q}', 'muéstrame la nota que dice {q}', 'consulta la nota de {q}', 'tengo notas sobre {q}',
      'qué escribí en las notas de {q}', 'en qué apunte aparece {q}', 'en mis notas hay algo sobre {q}'],
    validation: ['abre mi nota sobre {q}', 'dime qué guardé en apuntes de {q}'],
    test: ['localiza la nota de {q}', 'busca {q} entre mis notas', 'qué puse en mi apunte de {q}']
  },
  no_actuar: {
    train: ['no me agendes {a} todavía', 'no quiero reagendar {a}', 'no programes nada', 'todavía no apuntes {a}',
      'no anotes {a}', 'qué significa {q}', 'hola Luna cómo estás', 'no hagas cambios', 'no era una tarea solo te contaba',
      'quizá después tenga que {a}', 'cancela la idea no guardes nada', 'no quiero que me recuerdes {a}', 'gracias Luna',
      'estoy pensando en {a}', 'a lo mejor lo hago {t}', 'cómo funciona un recordatorio', 'sabes qué es {q}',
      'solo te contaba lo de {p}', 'me preguntaron si quería mover la tarea', 'mi amiga dijo que agende lo de {p}'],
    validation: ['por ahora no pongas un recordatorio de {a}', 'si algún día quisiera agendar {a}, cómo se hace'],
    test: ['no quiero que agendes {a} {t}', 'no muevas la tarea de {a}', 'mejor no hagas nada con lo de {p}']
  }
};

function random(seed) {
  let n=seed>>>0;
  return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0; return n/4294967296;};
}
function shuffle(items, next){
  for(let i=items.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[items[i],items[j]]=[items[j],items[i]];}
  return items;
}
const pick = (arr,next) => arr[Math.floor(next()*arr.length)];
export function dataset(split,{expanded=true}={}) {
  const next=random({train:120,validation:240,test:360}[split]);
  const rows=[];
  for(const [label,intent] of LABELS.entries()) {
    for(const [index,template] of CORPUS[intent][split].entries()){
      const examples = new Set();
      const add=() => {
        const person=pick(PEOPLE,next);
        const task=pick(TASKS,next).replace('{p}',person);
        return template.replace('{a}',task).replace('{p}',person).replace('{t}',pick(TIMES,next)).replace('{q}',pick(QUERIES,next));
      };
      for(let i=0;i<(split==='train'?22:14);i++)examples.add(add());
      for(const text of examples)rows.push({text,label,family:intent+':'+split+':'+index,x:features(text)});
    }
    if(split==='train')for(const [index,template] of EXTRA_TRAIN[intent].entries()){
      const examples=new Set();
      for(let i=0;i<85;i++){
        const person=pick(MORE_PEOPLE,next);
        const task=pick(MORE_TASKS,next).replace('{p}',person);
        examples.add(template.replace('{a}',task).replace('{p}',person).replace('{t}',pick(MORE_TIMES,next)).replace('{q}',pick(MORE_QUERIES,next)));
      }
      for(const text of examples)rows.push({text,label,family:intent+':extra:'+index,x:features(text)});
    }
  }
  if(split==='train'&&expanded){
    const chatRandom=random(761);
    for(const [label,intent] of LABELS.entries())for(const [index,template] of CHAT_TRAIN[intent].entries()){
      const examples=new Set();
      for(let i=0;i<90;i++){
        const person=pick(CHAT_PEOPLE,chatRandom), task=pick(CHAT_TASKS,chatRandom).replace('{p}',person);
        examples.add(template.replace('{a}',task).replace('{p}',person).replace('{t}',pick(CHAT_TIMES,chatRandom)).replace('{q}',pick(CHAT_QUERIES,chatRandom)));
      }
      for(const text of examples)rows.push({text,label,family:intent+':chat:'+index,x:features(text)});
    }
  }
  return [...new Map(rows.map(row=>[normalizedText(row.text),row])).values()];
}
function model(seed){
  const next=random(seed), weights=(size,scale)=>Float32Array.from({length:size},()=> (next()*2-1)*scale);
  return {w:weights(INPUT*HIDDEN,.18),b:new Float32Array(HIDDEN),v:weights(HIDDEN*LABELS.length,.23),c:new Float32Array(LABELS.length),threshold:.8,margin:.2};
}
function trainRow(net,row,lr){
  const {h,p}=forward(net,row.x), dh=new Float32Array(HIDDEN);
  p[row.label]-=1;
  for(let j=0;j<HIDDEN;j++){
    let delta=0;
    for(let k=0;k<p.length;k++){
      const i=j*p.length+k;
      delta+=net.v[i]*p[k];
      net.v[i]-=lr*p[k]*h[j];
    }
    dh[j]=delta*(1-h[j]*h[j]);
    net.b[j]-=lr*dh[j];
  }
  for(const [i,v] of row.x)for(let j=0;j<HIDDEN;j++)net.w[i*HIDDEN+j]-=lr*v*dh[j];
  for(let k=0;k<p.length;k++)net.c[k]-=lr*p[k];
}

export function evaluate(net, rows){
  let topCorrect=0, accepted=0, correct=0, wrongWrites=0, noActionWrites=0;
  const byIntent=Object.fromEntries(LABELS.map(label=>[label,{total:0,correct:0,abstained:0}]));
  for(const row of rows){
    const expected=LABELS[row.label];
    const {intent,top}=classify(net,row.text,row.x);
    const rec=byIntent[expected];
    rec.total++;
    if(top===expected)topCorrect++;
    if(intent==='aclarar'){rec.abstained++;continue;}
    accepted++;
    if(intent===expected){correct++;rec.correct++;}
    else if(intent==='crear'||intent==='reagendar'){wrongWrites++;if(expected==='no_actuar')noActionWrites++;}
  }
  return {total:rows.length,topCorrect,accepted,correct,wrongWrites,noActionWrites,byIntent};
}
export function train(custom=[],{expanded=true}={}){
  if(!Array.isArray(custom))throw Error('Los ejemplos deben ser una lista JSON.');
  const validation=dataset('validation'), test=dataset('test');
  const heldOut=new Set([...validation,...test].map(row=>normalizedText(row.text)));
  const training=dataset('train',{expanded}).filter(row=>!heldOut.has(normalizedText(row.text)));
  const known=new Map(training.map(row=>[normalizedText(row.text),row.label]));
  for(const [index,row] of custom.entries()){
    if(!row || typeof row.text!=='string' || !row.text.trim() || row.text.length>500 || !LABELS.includes(row.intent))
      throw Error(`Ejemplo adicional ${index+1} inválido: se espera texto de 1 a 500 caracteres e intención admitida.`);
    const key=normalizedText(row.text), label=LABELS.indexOf(row.intent);
    if(!key || heldOut.has(key))throw Error(`Ejemplo adicional ${index+1} vacío o reservado para evaluación.`);
    if(known.has(key)){
      if(known.get(key)!==label)throw Error(`Etiquetas en conflicto en el ejemplo adicional ${index+1}.`);
      continue;
    }
    known.set(key,label);
    training.push({text:row.text,label,family:'personalizado',x:features(row.text)});
  }
  const net=model(317), next=random(42);
  const buckets=LABELS.map((_,index)=>training.filter(row=>row.label===index));
  const max=Math.max(...buckets.map(rows=>rows.length));
  for(let epoch=0;epoch<24;epoch++){
    for(const bucket of buckets)shuffle(bucket,next);
    const balanced=Array.from({length:max},(_,index)=>buckets.map(bucket=>bucket[index % bucket.length])).flat();
    for(const row of shuffle(balanced,next))trainRow(net,row,.09/(1+epoch*.035));
  }
  const options=[];
  for(const threshold of [.55,.65,.75,.85,.92,.97]){
    net.threshold=threshold;
    options.push({threshold,...evaluate(net,validation)});
  }
  options.sort((a,b)=>a.wrongWrites-b.wrongWrites || b.correct-a.correct || (a.accepted-a.correct)-(b.accepted-b.correct));
  net.threshold=options[0].threshold;
  return {net, report:{training:training.length,validation:validation.length,untrainedTopCorrect:evaluate(model(317),test).topCorrect,threshold:net.threshold,
    validationResult:evaluate(net,validation),test:evaluate(net,test)}};
}

export function pack(net){
  const count=net.w.length+net.b.length+net.v.length+net.c.length+2;
  const buffer=Buffer.alloc(8+count*4);
  buffer.write('LUNAINT1');
  let pos=8;
  for(const data of [net.w,net.b,net.v,net.c,[net.threshold,net.margin]])for(const n of data){
    buffer.writeFloatLE(n,pos);pos+=4;
  }
  return buffer;
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [, , command='train', file='luna-intents.bin', ...sentence]=process.argv;
  if(command==='predict'){
    if(!sentence.length)throw Error('Uso: predict modelo.bin "frase"');
    console.log(JSON.stringify(classify(unpack(readFileSync(file)),sentence.join(' ')),null,2));
  }else if(command==='train' || command==='refresh'){
    const start=performance.now();
    const custom=sentence.length ? JSON.parse(readFileSync(sentence[0],'utf8')) : [];
    const {net,report}=train(custom);
    const buffer=pack(net);
    writeFileSync(file,buffer,{flag:command==='refresh'?'w':'wx'});
    console.log(JSON.stringify({...report,seconds:Math.round(performance.now()-start)/1000,
      processPeakMiB:Math.round(process.resourceUsage().maxRSS/1024),modelBytes:buffer.length},null,2));
  }else throw Error('Comandos: train [modelo.bin] [ejemplos.json], predict modelo.bin "frase"');
}

