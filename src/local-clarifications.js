import { localDateKey, toDateTime } from './reminders.js';

const weekdays=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const dayNames='domingo|lunes|martes|miercoles|jueves|viernes|sabado';
const numbers=['cero','una','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'];
const hours=`(?:\\d{1,2}|${numbers.join('|')}|uno)`;
const hh=(h,m=0)=>String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
const near=(reference,delta)=>{const d=new Date(+reference);d.setDate(d.getDate()+delta);return d;};
const formatDay=d=>new Intl.DateTimeFormat('es-MX',{weekday:'long',day:'numeric',month:'long'}).format(d);
const forWeekday=(day,reference,strict=false)=>{
  const n=weekdays.findIndex(name=>name.normalize('NFD').replace(/\p{M}/gu,'')===day);
  const delta=(n-reference.getDay()+7)%7;
  return near(reference,delta || (strict?7:0));
};
const hourNumber=s=>/^\d+$/.test(s)?Number(s):s==='uno'?1:numbers.indexOf(s);
const ask=(topic,text)=>({kind:'reply',topic,text});

export function normalizeLocalChat(text){
  // Whole tokens only; leave names like Paz, Domingo, Abril and Luna intact.
  return text.replace(/\bagndame\b/giu,'agéndame').replace(/\bmñn\b/giu,'mañana')
    .replace(/\bc\/[ \t]*/giu,'con ').replace(/\ba ls\b/giu,'a las')
    .replace(/\bq(?=[ \t])/giu,'qué').replace(/\bencuntra\b/giu,'encuentra')
    .replace(/\bxfa\b/giu,'por favor').replace(/\blo d la\b/giu,'lo de la').replace(/[ \t]+/g,' ').trim();
}

export function planClarification(raw,value,{draft,reference,tasks=[]}){
  if(/[\n;“”"«»]/.test(value))return null;
  // Read-only replies must never reach the agenda mutation path.
  const read=value.match(new RegExp(`^(?:(?:dime|muestrame) )?que (?:(?:tareas|eventos|citas|recordatorios|pendientes) )?tengo (hoy|manana|pasado manana) a las? (${hours})(?::([0-5]\\d))?(?:\\s*(am|pm|de la (?:manana|tarde|noche|madrugada)))?$`));
  if(read){
    const h=hourNumber(read[2]), m=Number(read[3]||0), period=read[4];
    if(h>23 || period && (h<1 || h>12))return ask('consulta','Esa hora no es válida. ¿A qué hora quieres que consulte la agenda?');
    const time=period ? hh(h%12+(/pm|tarde|noche/.test(period)?12:0),m) : hh(h,m);
    const date=localDateKey(near(reference,({hoy:0,manana:1,'pasado manana':2})[read[1]]));
    const times=!period && h>0 && h<=12 ? [hh(h%12,m),hh(h%12+12,m)] : [time];
    return {kind:'tasks',topic:'consulta',args:{dateFrom:date,dateTo:date,status:'all'},times};
  }
  if(/^(?:aun )?no (?:me )?(?:agendes|program[eé]s|pongas|crees|anotes|muevas|cambies|reagendes|borres)\b/.test(value) && !/\b(?:mejor|en su lugar|pero)\b/.test(value))return ask('sin_cambios','Entendido. No hice cambios en tu agenda.');
  if(/^(?:ayer|anoche|la semana pasada)[, ]+.*\b(?:fui|fuimos|estuve|visite|compre|vi|pague)\b/.test(value) || /^(?:que flojera|(?:me )?da flojera|no tengo ganas de)\b/.test(value))return ask('sin_cambios','No programé ningún recordatorio.');
  if(/^(?:ya )?no voy a ir (?:con|a)\b/.test(value))return ask('sin_cambios','No cambié nada. Si quieres cancelar una cita que ya existe, dime cuál.');

  // These cases need capabilities or facts beyond an ordinary one-off reminder.
  if(/^(?:si (?:no )?|siempre y cuando |a menos que )/.test(value))return ask('condicion','No puedo comprobar esa condición por mi cuenta. ¿Quieres un aviso a una hora fija para decidir ese día?');
  if(/^cuando (?:salga|llegue|termine|regrese)\b/.test(value) && /\b(?:recuerdame|avisame|agendame)\b/.test(value))return ask('condicion','No puedo detectar automáticamente cuándo ocurre eso. ¿A qué hora fija quieres que te avise?');
  const relativeEvent=value.match(new RegExp(`^(?:avisame|recuerdame|notificame) (${hours}|un) (minutos?|horas?) antes (?:de |del )(.+)$`));
  if(relativeEvent){
    const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/^(?:la|el|los|las)\s+/,'');
    const key=fold(relativeEvent[3]);
    const matches=tasks.filter(task=>!task.completed && fold(task.title)===key && +toDateTime(task)>+reference);
    const amount=relativeEvent[1]==='un'?1:hourNumber(relativeEvent[1]);
    if(matches.length!==1 || amount<1)return ask('referencia','¿De qué evento se trata y en qué fecha y a qué hora empieza? No encontré una única coincidencia futura.');
    if(draft)return ask('referencia','Encontré el evento, pero ya hay un borrador abierto. Complétalo o descártalo antes de preparar otro aviso.');
    const at=new Date(+toDateTime(matches[0])-amount*(relativeEvent[2].startsWith('hora')?60:1)*60000);
    if(+at<=+reference)return ask('referencia','La hora calculada para ese aviso ya pasó. ¿A qué hora prefieres que te avise?');
    return {kind:'action',topic:'referencia',action:'crear_tarea',args:{title:'Aviso: '+matches[0].title,date:localDateKey(at),time:hh(at.getHours(),at.getMinutes())}};
  }
  if(/^(?:avisame|recuerdame|notificame)\b.*\b(?:minutos?|horas?)\s+(?:antes|despues) (?:de |del )/.test(value))return ask('referencia','¿De qué evento se trata y en qué fecha y a qué hora empieza? Con eso puedo calcular el aviso; no lo he programado.');
  if(/^(?:lo mismo|igual que|repite lo)\b.*\b(?:ayer|anoche|la vez pasada)\b/.test(value))return ask('referencia','¿Qué tarea quieres usar como referencia? Dime si quieres copiarla o moverla, a qué fecha y a qué hora exacta.');
  if(/^(?:mueve|cambia|reagenda|pasa)\b.*\b(?:antes|despues) de\b/.test(value))return ask('referencia','¿Cuáles son las dos tareas y cuánto tiempo antes o después quieres moverla? Si importa, dime si cuento desde el inicio o el fin.');

  const note=value.match(/^(?:tomame nota|toma nota|anota en (?:mis )?notas|escribe una nota)\s*:\s*(.+)$/);
  if(note){
    if(draft)return ask('nota','Hay un recordatorio abierto. El texto de la nota no cambió el borrador ni activó ninguna alarma.');
    const content=raw.slice(-note[1].length);
    return {kind:'note-draft',topic:'nota',content,text:'Preparé el texto como nota, no como alarma. Guárdalo desde Notas si quieres conservarlo.'};
  }
  if(new RegExp(`\\bcada (?:ultimo|primer|segundo|tercer|cuarto) (?:${dayNames}) del mes\\b`).test(value))return ask('repeticion','Esa regla depende del día de la semana, no del número de día del mes. No guardé una serie. ¿Quieres agendar sólo la próxima fecha? Dime a qué hora.');
  if(new RegExp(`(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo),.*\\b(?:menos|excepto|salvo) (?:esta|la proxima) semana\\b`).test(value))return ask('repeticion','No guardé una serie que incluya la semana que quieres saltarte. ¿En qué fecha debe empezar y a qué hora exacta, de mañana o de tarde/noche?');
  if(/\b(?:cada \d+ (?:horas?|dias?|semanas?)|todos los (?:dias|lunes)|repite cada)\b/.test(value) && /^(?:recuerdame|agendame|agenda|ponme|repite)\b/.test(value))return ask('repeticion','¿Qué día y a qué hora exacta debe empezar la repetición? Todavía no programé ningún aviso.');
  if(new RegExp(`^(?:hoy|manana|pasado manana|el (?:${dayNames}))\\b.+\\by (?:hoy|manana|pasado manana|el (?:${dayNames}))\\b`).test(value))return ask('varias','Veo dos tareas con fechas distintas. ¿Cuál preparo primero y a qué hora? No las junté en un solo recordatorio.');
  if(/^(?:junta|reunion|cita|comida|desayuno|cena)\b.*\by (?:luego|despues)\b/.test(value))return ask('varias','Veo dos eventos. ¿Qué día y a qué hora empieza el primero? Para el segundo, dime si el tiempo cuenta desde que empieza o desde que termina el primero.');

  const correction=value.match(new RegExp(`^(?:ponme|agenda|agendame|programa|apunta|recuerdame) (.{1,95}?) (?:el|este) (${dayNames}),? no,? mejor (?:el|este) (${dayNames})(?: a las? (${hours})(?::([0-5]\\d))?)?$`));
  if(correction){
    if(draft)return ask('correccion','Ya hay un borrador abierto. No lo cambié con esta orden nueva; puedes completarlo o descartarlo primero.');
    if(/[,?!]|\b(?:cada|excepto|antes|despues|y (?:luego|tambien)|con|urgente|prioridad|a las?)\b/.test(correction[1]))return ask('correccion','Entendí el cambio de día. ¿Cuál es el título y qué otros detalles debo conservar? No guardé nada.');
    const offset=correction[0].indexOf(' ')+1;
    const title=raw.slice(offset,offset+correction[1].length);
    const date=forWeekday(correction[3],reference);
    const h=correction[4]===undefined?undefined:hourNumber(correction[4]),m=Number(correction[5]||0);
    if(localDateKey(date)===localDateKey(reference))return ask('fecha',`¿Te refieres a hoy (${formatDay(date)}) o al ${formatDay(near(date,7))}?`);
    if(h!==undefined && h>23)return ask('hora','La hora de la corrección no es válida. ¿Qué hora exacta quieres usar?');
    const times=h>0 && h<=12 ? [hh(h%12,m),hh(h%12+12,m)] : undefined;
    return {kind:'action',topic:'correccion',action:'crear_tarea',args:{title,date:localDateKey(date),...(h!==undefined&&!times?{time:hh(h,m)}:{})},times};
  }
  const other=value.match(new RegExp(`^el (${dayNames}) que viene no,? el otro(?:,|\\s|$)`));
  if(other){const first=forWeekday(other[1],reference,true),second=near(first,7);return ask('correccion',`Entendí que descartas el ${formatDay(first)}. ¿Quieres agendar la cita para el ${formatDay(second)}? ¿A qué hora?`);}
  const personCorrection=value.match(new RegExp(`^a las? (${hours}) con [^,]+,? (?:bueno|perdon|mejor),? con ([^,]+)(?:,|$)`));
  if(personCorrection){
    const h=hourNumber(personCorrection[1]), offset=personCorrection[0].lastIndexOf(personCorrection[2]);
    const who=raw.slice(offset,offset+personCorrection[2].length);
    const times=h>=1 && h<=12?[hh(h%12),hh(h%12+12)]:undefined;
    if(draft?.action==='crear_tarea' && !['confirm','conflict'].includes(draft.missingField) && times && /^[\p{L} .'-]{1,60}$/u.test(who)){
      return {kind:'action',topic:'correccion',action:draft.action,resume:true,args:{personName:who,aclarar:'time'},times};
    }
    return ask('correccion',`Entendí la corrección: con ${who}. ${draft?'No cambié el borrador todavía. ':''}¿Qué día es${times?' y son las '+times.join(' o las '):''}?`);
  }
  const titleCorrection=value.match(/^(comprar|llevar|recoger|pedir) .+?,? (?:ah )?no,? .+? mejor (.+)$/);
  if(titleCorrection)return ask('correccion',`Entendí «${titleCorrection[1]} ${raw.slice(-titleCorrection[2].length)}», no la primera opción. ¿Quieres un recordatorio? Dime fecha y hora.`);
  const eventCorrection=value.match(new RegExp(`^(?:cita|reunion|junta) a las? (${hours}),? o sea,? .+? pero es a las? (${hours})$`));
  if(eventCorrection){const h=hourNumber(eventCorrection[2]);return ask('correccion',`Entendí que el evento es a las ${h}, no a la hora de salida. ¿Qué día es y son las ${h} de la mañana o de la tarde/noche?`);}

  const midnight=value.match(new RegExp(`\\bmedianoche (?:del|de) (${dayNames})\\b`));
  if(midnight){const first=forWeekday(midnight[1],reference);return ask('hora',`¿Te refieres a las 00:00 al empezar el ${formatDay(first)} o a las 00:00 del ${formatDay(near(first,1))}, al terminar ese día?`);}
  if(/\b(?:a las? )?(?:12|doce) y media de la (?:noche|madrugada)\b/.test(value))return ask('hora','Entendí las 00:30, media hora después de medianoche. ¿Al comienzo de qué fecha? Si hay que vincular a alguien a la cita, dime con qué nombre está guardado.');
  const quarter=value.match(new RegExp(`^(?:un cuarto para las? (${hours})|(?:las? )?(${hours}) menos cuarto)\\b`));
  if(quarter){const h=hourNumber(quarter[1]||quarter[2]);if(h>=1 && h<=12)return ask('hora',`¿Qué fecha es y te refieres a ${hh((h+11)%12,45)} o a ${hh((h+11)%12+12,45)}?`);}
  if(/\b(?:en|dentro de) ocho dias\b/.test(value))return ask('fecha',`¿Te refieres a la próxima semana (${formatDay(near(reference,7))}) o a ocho días exactos (${formatDay(near(reference,8))})? Si quieres agendarlo, ¿a qué hora?`);
  if(/\b(?:en |para (?:la )?|a la |esta )quincena\b/.test(value))return ask('fecha','¿Qué fecha quieres usar para la quincena: el 15, fin de mes u otro día? ¿A qué hora?');
  if(/^(?:el|para el) (?:[1-9]|[12]\d|3[01])\s+(?!de\s+\p{L})/u.test(value))return ask('fecha','¿De qué mes es ese día? Si quieres agendarlo, dime también a qué hora.');
  const vagueTime=value.match(/^(?:recuerdame|avisame|agendame|apuntame)\s+(.*?)(?:\b(?:al rato|en un rato|mas tarde))(?:,? por favor)?$/);
  if(vagueTime){
    if(draft)return ask('hora','Ya hay un borrador abierto. Complétalo o cancélalo antes de hacer otro recordatorio.');
    const commandEnd=value.indexOf(' ')+1;
    let title=raw.slice(commandEnd,commandEnd+vagueTime[1].length).trim().replace(/(?:^|[ ,]+)por favor(?:,)?$/i,'').replace(/[ ,]+$/,'');
    const day=title.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/(?:^| )(pasado manana|manana|hoy)$/);
    if(day)title=title.slice(0,day.index).trim();
    // A vague hour is not permission to simplify away another date, person or condition.
    const titleValue=title.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    if(title.length>100||/[,?!]|\b(?:y|no|si|o|pero|cada|antes|despues|con|nota|prioridad|urgente|hoy|ayer|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|a las?|en \d+|\d{1,2} de|este mes|\d{4}-\d{2}-\d{2})\b|\d[/:]\d/.test(titleValue))return null;
    if(/^(?:lo de la tarea|lo de la clase|lo de eso|lo de hoy|la tarea|eso|esto|lo que te dije)$/i.test(title))title='';
    const date=localDateKey(near(reference,({'hoy':0,'manana':1,'pasado manana':2})[day?.[1]]??0));
    const dayLabel=date===localDateKey(reference)?'hoy':`el ${formatDay(new Date(date+'T12:00'))}`;
    return {kind:'action',topic:'hora',action:'crear_tarea',args:{date,aclarar:'time',...(title?{title}:{})},timeQuestion:title
      ?`¿A qué hora exacta quieres que te avise ${dayLabel}?`
      :`¿A qué tarea te refieres y a qué hora quieres que te avise ${dayLabel}? Puedes decirme cada dato por separado.`};
  }
  if(/^(?:hoy|manana|pasado manana)[, ]+/.test(value) && /\b(?:en la manana|en la tarde|por la manana|por la tarde|tipo tardecita)\b/.test(value))return ask('hora','¿Quieres que te lo recuerde ese día? Si sí, dime la hora exacta; no voy a elegirla por ti.');

  if(/\bdoctor manana a las?\b/.test(value))return ask('persona','¿«Mañana» es el apellido del doctor o el día de la llamada? Dime la fecha y si esa hora es de mañana o de noche.');
  if(/^(?:ir|pasar|quedar) con [\p{L} ]+? (?:al|a la) \p{L}/u.test(value))return ask('persona','Entendí que mencionas a una persona y un lugar. ¿Quieres agendar la salida? ¿Qué día y a qué hora?');
  if(/^(?:ver|visitar|llamar|comer|llevar|recoger)\b.*\b(?:el sabado|el lunes|en mayo|la de la farmacia)\b/.test(value))return ask('persona','¿Quieres que lo agende? Confírmame la fecha exacta y la hora; no voy a elegir una persona sin confirmación.');
  if(/^(?:hoy|manana|pasado manana) \d{1,2} .+\bno se me olvide$/.test(value))return ask('mensaje_corto','Entendí que quieres un recordatorio. ¿Cuál es el lugar o la tarea, y a esa hora te refieres de mañana o de tarde/noche?');
  const shortFamily=value.match(/^(?:agendame|recuerdame|ponme|programame) (hoy|manana|pasado manana)\s+(.{1,100}?)\s+con mi ama a las? (\d{1,2})(?::([0-5]\d))?\s*(am|pm)$/);
  if(shortFamily){
    if(draft)return ask('mensaje_corto','Hay un borrador abierto. Complétalo o descártalo antes de preparar otro recordatorio.');
    if(/\b(?:y|no|si|pero|cada|antes|despues|o|urgente|prioridad)\b|[,?!]/.test(shortFamily[2]))return null;
    const h=Number(shortFamily[3]);
    if(h<1 || h>12)return ask('hora','El horario con AM/PM no es válido. ¿Qué hora exacta quieres usar?');
    const date=near(reference,({hoy:0,manana:1,'pasado manana':2})[shortFamily[1]]);
    const time=hh(h%12+(shortFamily[5]==='pm'?12:0),Number(shortFamily[4]||0));
    const titleOffset=shortFamily[0].indexOf(' ')+1+shortFamily[1].length+1;
    const activity=raw.slice(titleOffset,titleOffset+shortFamily[2].length);
    const title=/^(?:el )?super$/.test(shortFamily[2])?'Ir al súper':activity;
    return {kind:'action',topic:'mensaje_corto',action:'crear_tarea',args:{title,date:localDateKey(date),time},personMeaning:'mother'};
  }
  return null;
}
