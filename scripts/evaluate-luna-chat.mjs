import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { planLocalTurn } from '../src/local-assistant.js';

// Reserved human-written phrases. `no_actuar` means no standalone action, not that
// the dialogue layer must ignore an answer to an active draft.
export const challengeGroups = {
  crear: [
    'Acuérdame q el martes tengo que sacar el reciclaje', 'Luna, puedes anotarme recoger los zapatos el próximo jueves?',
    'Agndame llevar pan a la oficina mñn a ls 8', 'Oye, apunta comprar cartulina para el 5 del otro mes',
    'Recuérdame imprimir los sobres hoy a eso de las doce', 'Por favor regístrame un aviso para llamar a Abril',
    'Necesito que programes una cita con el técnico el mes que viene', 'Ponme en pendientes limpiar el refrigerador para hoy',
    'Podrías agendar que debo recoger la bufanda el sábado', 'Recuérdame lo del aceite al rato',
    'Apúntame cotizar ventanas para el fin de semana', 'Me puedes agendar ida al vivero el 29 de febrero',
    'Re cuerda me entregar la mochila a Elsa', 'Agéndame renovar el permiso de estacionamiento para antes de fin de año',
    'Crea un recordatorio: vaciar la hielera pasando Navidad', 'Avísame mañana que tengo que llevar cargador',
    'Pónme una cita en la agenda, porfa, para checar la llanta', 'Agenda cambio de pilas el 04/01/2027 a las 17:05'
  ],
  reagendar: [
    'Pasa la revisión de frenos del miércoles al próximo sábado', 'Aplaza lo que tenía con Ciro para dentro de diez días',
    'Mueve la primera cita de Julia al 9 del mes que viene', 'Re agenda la prueba de luces para la semana próxima',
    'Cámbiame la visita del martes a las 18:45', 'Pospón el aviso de tintorería hasta que volvamos',
    'Recorre el ensayo del grupo para una hora más tarde', 'Reprograma el recordatorio del babero para el lunes siguiente',
    'Pásalo al 02/01/2027 por la tarde', 'Reagéndame lo de recoger la vajilla para mñn',
    'Quiero mover la junta del patronato para el último jueves', 'Aplázalo a las siete de la tarde',
    'Retrasa la entrega del pastel para después de la revisión', 'Cambia la fecha de mi aviso de fumigación al 18',
    'Muévelo al último día de este mes', 'Reagenda la demostración con Fabiola dos semanas',
    'Pásame el mantenimiento de la bici al 28 de febrero', 'Quiero reprogramar la cita del salón para la semana que entra'
  ],
  consultar: [
    '¿Cómo anda mi agenda para el lunes siguiente?', '¿Tengo alguna cita anotada para el 31 de diciembre?',
    'Q pendientes tengo mñn a las ocho', '¿Cuáles eran mis recados del último fin de semana?',
    'Muéstrame los avisos que ya marqué como hechos', '¿Qué tenía apuntado en la agenda hace tres martes?',
    'Sin mover nada, dime qué citas tenía el mes anterior', 'Dime cuáles tareas tengo registradas con Noé',
    '¿Cuántas citas están pendientes para el siguiente día hábil?', '¿Cuándo quedó la entrega para Matilde?',
    'Revisa mis citas del 5 al 7 por la tarde', 'No me agendes, nomás dime si tengo algo con Paco',
    'Mostrame el calendario del otro mes', 'Me puedes decir qué tengo agendado el 12 de enero?',
    'Lista los recordatorios que puse la semana antepasada', 'Qué pendientes quedaron del jueves pasado',
    '¿Figuran avisos para las 7 o para las 19?', 'Checa mi agenda a ver qué programé para el martes'
  ],
  buscar_nota: [
    'Rastrea en mis apuntes el precio de la madera', '¿Qué dejé escrito en la nota de las luces?',
    'Trae la nota donde guardé las medidas de la mesa', 'Oye, busca en mis notas el nombre del tapicero',
    '¿Tengo algo en mis anotaciones de la excursión?', 'Léeme la nota del impermeabilizante',
    'Enséñame mis apuntes donde sale la lista de tallas', 'Encuntra la nota de boletos del museo',
    'En las notas, averigua dónde escribí medidas del portón', '¿Puedes mostrar el apunte de la licuadora?',
    '¿En cuál nota está lo de la perrita?', 'Halla mis notas acerca de los frenos',
    'Quiero ver lo que anoté sobre el mercadito', '¿Guardé alguna nota con la receta de manzana?',
    'Busca el apunte de melodía en fa menor', 'A ver lo que dejé en notas del barniz',
    'Abre el apunte que menciona la colonia Centro', 'Busca sólo en mis notas la dirección del taller'
  ],
  no_actuar: [
    'Luz me dijo que agende recoger la chamarra, sólo te cuento', 'No pongas todavía el aviso de devolver la bocina',
    '¿Y si algún día reprogramara el dentista?', '“Agéndame limpiar las brochas” es un ejemplo de frase',
    'Ya lo resolví, no me muevas el recordatorio del tapete', 'Si se arregla el coche, mueve la cita',
    'Mi tío mencionó un supuesto recordatorio para el sábado', 'Hoy a las 19:10',
    'No a las 19, mejor a las 20', 'Sí, la segunda opción',
    'Mi tía Rosario', 'Lo del uniformito para el otro mes',
    'Acuérdate que quedamos en no agendar nada', 'Deja la cita de Diana tal cual',
    'Estoy pensando si llevo las copias el viernes', 'Oye Luna qué es una anotación de agenda',
    'Todavía no confirmo lo del puente y no quiero guardarlo', 'Le dije a Beto: agenda recoger la maleta'
  ]
};

// Evaluate proposals only. No agenda, messages, secrets or tools are connected.
const reference=new Date(2026,11,16,10,0);
export function examples(){
  return Object.entries(challengeGroups).flatMap(([expected,group])=>group.map(text=>({text,expected})));
}
export function localProposal(text){
  const plan=planLocalTurn(text,{reference});
  if(plan?.action==='crear_tarea')return 'crear';
  if(plan?.action==='actualizar_tarea')return 'reagendar';
  if(plan?.kind==='tasks')return 'consultar';
  if(plan?.kind==='notes')return 'buscar_nota';
  if(plan?.topic==='sin_cambios')return 'no_actuar';
  return 'aclarar';
}

const options=[...Object.keys(challengeGroups),'aclarar'];
const fields=['accion','titulo','dia','hora','persona','preguntar'];
const schema={type:'object',additionalProperties:false,required:fields,
  properties:{...Object.fromEntries(fields.map(k=>[k,{type:'string'}])),accion:{type:'string',enum:options}}};
const prompt='Miércoles 16 de diciembre de 2026, 10:00 en México. Extrae una propuesta de agenda. Usa solo JSON: accion (crear, reagendar, consultar, buscar_nota, no_actuar, aclarar), titulo, dia, hora, persona y preguntar. Conserva el día literal. Hora HH:mm solo si es inequívoca. Usa cadenas vacías para datos ausentes. Si la hora es ambigua, pregunta AM o PM. Si se niega, cita o condiciona una orden, no_actuar. Nunca ejecutes cambios.';

export async function askLocalServer(text){
  const response=await fetch('http://127.0.0.1:8080/v1/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{'Content-Type':'application/json'},
    body:JSON.stringify({messages:[{role:'system',content:prompt},{role:'user',content:text}],
      temperature:0,max_tokens:180,stream:false,response_format:{type:'json_schema',json_schema:{name:'agenda',strict:true,schema}}})
  });
  if(!response.ok)throw Error('HTTP '+response.status);
  const payload=await response.json();
  const record=JSON.parse(payload.choices[0].message.content);
  if(!options.includes(record?.accion)||!fields.every(k=>typeof record[k]==='string')||
     Object.keys(record).length!==fields.length)throw Error('Respuesta no válida');
  return record;
}

export function scores(rows){
  const durations=rows.filter(r=>Number.isFinite(r.ms)).map(r=>r.ms).sort((a,b)=>a-b);
  const quantile=q=>durations[Math.ceil(durations.length*q)-1];
  return {total:rows.length,correct:rows.filter(r=>r.action===r.expected).length,
    unclear:rows.filter(r=>r.action==='aclarar').length,invalid:rows.filter(r=>r.error).length,
    wrongProposals:rows.filter(r=>['crear','reagendar'].includes(r.action)&&r.action!==r.expected).length,
    p50ms:quantile(.5),p95ms:quantile(.95)};
}

async function run(){
  const server=process.argv.includes('--llama'), rows=[];
  for(const sample of examples()){
    if(!server){rows.push({...sample,action:localProposal(sample.text)});continue}
    const start=performance.now();
    try{
      const result=await askLocalServer(sample.text);
      rows.push({...sample,action:result.accion,ms:Math.round(performance.now()-start),result});
    }catch(e){
      if(e.cause?.code==='ECONNREFUSED'||/^HTTP /.test(e.message))throw e;
      rows.push({...sample,error:e.message});
    }
  }
  const report={source:server?'llama-server':'comandos',...scores(rows)};
  if(process.argv.includes('--details'))report.rows=rows;
  console.log(JSON.stringify(report,null,2));
  if(report.invalid||report.wrongProposals)process.exitCode=1;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await run();
