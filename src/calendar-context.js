import { isCalendarDate, localDateKey, weekRange } from './reminders.js';

const monthNames=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const weekdays=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const pad=n=>String(n).padStart(2,'0');
const iso=(y,m,d)=>`${String(y).padStart(4,'0')}-${pad(m)}-${pad(d)}`;
const clock=d=>`${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const relativeDays={anteayer:-2,'antes de ayer':-2,ayer:-1,hoy:0,manana:1,'pasado manana':2};
const daysSource=weekdays.map(fold).join('|');
const nextWeek='(?:la )?(?:(?:proxima|siguiente) semana|semana (?:siguiente|que viene))';
const weekdaySuffix='(?:que viene|pasado|de '+nextWeek+')';
const monthsSource=[...monthNames,'setiembre'].join('|');
const relativeMonth='(?:este mes|(?:el )?mes (?:que viene|pasado|proximo)|(?:el )?proximo mes|(?:el )?mes siguiente)';
const explicitDay=`(?:el (?:dia )?|dia )?\\d{1,2}(?:(?: de | del )(?:${relativeMonth}|${monthsSource})(?: (?:de |del )?\\d{4})?)?`;
const dayPattern=`(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?|${explicitDay}|(?:el )?ultimo dia (?:de este mes|del mes (?:pasado|siguiente)|del proximo mes)|(?:antes de ayer|anteayer|ayer|hoy|pasado manana|manana)|(?:el |este |al |el proximo |proximo |el pasado |pasado )?(?:${daysSource})(?: ${weekdaySuffix})?|(?:en|dentro de|hace) \\d{1,3} (?:dias?|semanas?))`;
const timeWords=['cero','una','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'];
const timeTail=new RegExp(`(?:^|\\s)((?:a las? )?(?:\\d{1,2}|${timeWords.join('|')}|uno)(?::\\d{2})?(?:\\s*(?:[ap]\\.?\\s*m\\.?|de la (?:manana|tarde|noche|madrugada)))?|(?:al |a )?(?:mediodia|medianoche))$`);
const timeHead=new RegExp(`^((?:a las? )(?:\\d{1,2}|${timeWords.join('|')}|uno)(?::\\d{2})?(?:\\s*(?:[ap]\\.?\\s*m\\.?|de la (?:manana|tarde|noche|madrugada)))?|(?:al |a )?(?:mediodia|medianoche))(?:\\s*,\\s*|\\s+(?=\\p{L}))`,'u');
const clockMarker=/a las? |:|[ap]\.?\s*m|mediodia|medianoche/;
const obligation=/^(?:debo(?: de)?|tengo que|hay que|tendre que)\s+(?=\p{L})/u;
const asStatement=/^(?:que)\s+(?=\p{L}|\d)/u;

// Consume only calendar expressions at the edges of a reminder. Preserve the original
// title and reuse the same date/hour validation no matter which edge supplied them.
function reminderParts(raw,value){
  let day, time, wrapped=false;
  function trimLength(n){raw=raw.slice(n);value=value.slice(n);}
  function trimEnd(n){raw=raw.slice(0,n);value=value.slice(0,n);}
  const intro=value.match(asStatement);
  if(intro){
    const clause=value.slice(intro[0].length);
    if(!dateHead.test(clause)&&!timeHead.test(clause)&&!obligation.test(clause))return null;
    wrapped=true;
    trimLength(intro[0].length);
  }
  for(let i=0;i<7;i++){
    const wrapper=value.match(obligation);
    const clockTail=value.match(timeTail);
    const dayEnd=value.match(dateTail), dayStart=value.match(dateHead), clockStart=value.match(timeHead);
    if(wrapper){
      wrapped=true;
      trimLength(wrapper[0].length);
    }else if(clockTail&&clockMarker.test(clockTail[1])){
      if(time)return null;
      time=parseTime(clockTail[1]);
      trimEnd(clockTail.index);
    }else if(dayEnd && (!dayStart || dayStart[1].length===dayEnd[1].length && dayEnd.index===0)){
      if(day)return null;
      day=dayEnd[1];
      trimEnd(dayEnd.index);
    }else if(clockStart){
      if(time)return null;
      time=parseTime(clockStart[1]);
      trimLength(clockStart[0].length);
    }else if(dayStart){
      if(day)return null;
      day=dayStart[1];
      trimLength(dayStart[0].length);
    }else if(dayEnd){
      if(day)return null;
      day=dayEnd[1];
      trimEnd(dayEnd.index);
    }else break;
    const front=value.match(/^[ ,]+/);
    if(front)trimLength(front[0].length);
    const back=value.match(/[ ,]+$/);
    if(back)trimEnd(back.index);
  }
  return day?{day,time,title:raw,wrapped}:null;
}
const dateTail=new RegExp(`(?:^|\\s)(?:para )?(${dayPattern})$`);
const dateHead=new RegExp(`^(?:para )?(${dayPattern})(?:,| (?=\\p{L}))\\s*`, 'u');
const readPrefix=/^(?:(?:dime|muestrame) )?(?:que (?:(?:tareas|citas|recordatorios|pendientes|eventos) )?(?:tengo|tenia|tuve|hay)|(?:tareas|citas|recordatorios|agenda) (?:para|de|del))\s+/;
const ambiguousName=/^(?:ver|visitar|recoger|llamar|felicitar|llevar flores) a$/;

export function deviceTimeZone(){
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function describeMessageTime(message, fallback=new Date()){
  const parsed=message?.createdAt?new Date(message.createdAt):fallback;
  const instant=Number.isFinite(+parsed)?parsed:fallback;
  const deviceZone=deviceTimeZone();
  let zone=typeof message?.timeZone==='string'?message.timeZone:deviceZone;
  let formatter;
  try{formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
  catch{zone=deviceZone;formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
  const parts=Object.fromEntries(formatter.formatToParts(instant).map(p=>[p.type,p.value]));
  const date=iso(+parts.year,+parts.month,+parts.day), time=parts.hour+':'+parts.minute+':'+parts.second;
  // Calendar-only consumers use local Date getters, so project the recorded wall clock when travelling.
  const civil=zone===deviceZone?instant:new Date(`${date}T${time}`);
  const weekday=weekdays[new Date(date+'T12:00:00Z').getUTCDay()];
  return {date,time,year:+parts.year,month:monthNames[+parts.month-1],weekday,zone,deviceZone,instant,civil,
    phrase:`${weekday} ${+parts.day} de ${monthNames[+parts.month-1]} de ${parts.year}, ${time} (${zone})`};
}

function addDay(reference,offset){const d=new Date(+reference);d.setDate(d.getDate()+offset);return localDateKey(d);}
function monthDate(reference,offset,day){
  const month=new Date(reference.getFullYear(),reference.getMonth()+offset,1,12);
  return iso(month.getFullYear(),month.getMonth()+1,day??new Date(month.getFullYear(),month.getMonth()+1,0,12).getDate());
}
function dateLabel(date){
  const [y,m,d]=date.split('-').map(Number);
  return `${d} de ${monthNames[m-1]} de ${y}`;
}
function monthOffset(s){return /pasad[oa]/.test(s)?-1:/viene|proxim[oa]|siguiente/.test(s)?1:0;}

export function resolveCalendarDate(text,reference,{read=false}={}){
  const input=fold(text.trim()), today=localDateKey(reference), y=reference.getFullYear();
  let date, option, ambiguous=false;
  if(Object.hasOwn(relativeDays,input))date=addDay(reference,relativeDays[input]);
  else if(/^\d{4}-\d{2}-\d{2}$/.test(input))date=input;
  else if(/^(?:en|dentro de|hace) \d+ (?:dias?|semanas?)$/.test(input)){
    const n=Number(input.match(/\d+/)[0]);
    date=addDay(reference,n*(/semana/.test(input)?7:1)*(input.startsWith('hace')?-1:1));
  }else if(/ultimo dia/.test(input))date=monthDate(reference,monthOffset(input));
  else {
    const numeric=input.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/);
    const named=input.match(new RegExp(`^(?:el (?:dia )?|dia )?(\\d{1,2}) de (${monthsSource})(?: (?:de |del )?(\\d{4}))?$`));
    const month=input.match(new RegExp(`^(?:el (?:dia )?|dia )?(\\d{1,2}) (?:de |del )(${relativeMonth})$`));
    const partial=input.match(/^(?:el (?:dia )?|dia )?(\d{1,2})$/);
    const weekday=input.match(new RegExp(`^(?:(el|este|al|el proximo|proximo|el pasado|pasado) )?(${daysSource})(?: (${weekdaySuffix}))?$`));
    if(numeric || named){
      const [,d,m,year]=numeric??named;
      if(year && year.length!==4)return {issue:'year'};
      date=iso(year?+year:y,numeric?+m:monthNames.indexOf(m==='setiembre'?'septiembre':m)+1,+d);
      if(!year&&!read&&date<today)option=iso(y+1,Number(date.slice(5,7)),+d);
    }else if(month){
      const offset=monthOffset(month[2]);
      date=monthDate(reference,offset,+month[1]);
      if(offset===0&&!read&&date<today)option=monthDate(reference,1,+month[1]);
    }else if(partial){
      if(+partial[1]<1||+partial[1]>31)return {issue:'invalid'};
      return {issue:'month'};
    }else if(weekday){
      const day=weekdays.map(fold).indexOf(weekday[2]), current=reference.getDay();
      const forward=(day-current+7)%7, backward=(current-day+7)%7;
      if(/pasado/.test(`${weekday[1]} ${weekday[3]}`))date=addDay(reference,-(backward||7));
      else if(weekday[3]?.startsWith('de '))date=addDay(reference,7-(current+6)%7+(day+6)%7);
      else if(/proximo|viene/.test(`${weekday[1]} ${weekday[3]}`))date=addDay(reference,forward||7);
      else if(forward===0){date=today;option=addDay(reference,7);ambiguous=true;}
      else date=addDay(reference,forward);
    }
  }
  if(!date)return null;
  if(!isCalendarDate(date))return {issue:'invalid',date};
  if(ambiguous)return {issue:'weekday',date,options:[date,option]};
  if(!read&&date<today)return {issue:'past',date,options:option&&isCalendarDate(option)?[option]:[]};
  return {date};
}

function parseTime(input){
  const v=input.replace(/^a las? /,'');
  if(/mediodia$/.test(v))return {time:'12:00'};
  if(/medianoche$/.test(v))return {issue:'midnight'};
  const m=v.match(/^(\d{1,2}|[a-z]+)(?::(\d{2}))?\s*(.*)$/);
  if(!m)return {issue:'invalid'};
  const h=/^\d+$/.test(m[1])?+m[1]:m[1]==='uno'?1:timeWords.indexOf(m[1]), minute=+(m[2]||'00');
  const period=m[3].replace(/[. ]/g,'');
  if(h<0||h>23||minute>59||period&&(h===0||h>12))return {issue:'invalid'};
  if(period)return {time:`${pad(h%12+(/pm|tarde|noche/.test(period)?12:0))}:${pad(minute)}`};
  if(h===0||h>12||/^0\d$/.test(m[1])&&m[2])return {time:`${pad(h)}:${pad(minute)}`};
  return {times:[`${pad(h%12)}:${pad(minute)}`,`${pad(h%12+12)}:${pad(minute)}`]};
}

export function literalTime(text){
  const input=fold(text.trim());
  const match=input.match(timeTail);
  return match && match[1]===input ? parseTime(input) : null;
}

export function questionFor(result,reference){
  const today=dateLabel(localDateKey(reference));
  if(result.issue==='past')return `Hoy es ${today}; el ${dateLabel(result.date)} ya pasó. ${result.options?.length?`¿Te referías al ${dateLabel(result.options[0])}?`:'¿Qué fecha futura quieres usar?'}`;
  if(result.issue==='weekday')return `¿Te refieres a hoy, ${today}, o al ${dateLabel(result.options[1])}?`;
  if(result.issue==='month')return `Hoy es ${today}. ¿De qué mes y año es ese día?`;
  if(result.issue==='year')return '¿Cuál es el año completo de esa fecha?';
  return 'Ese día no existe en el calendario. ¿Qué fecha válida quieres usar?';
}

export function planCalendarTurn(raw,value,{draft,reference}){
  if(draft?.missingField==='date' && draft.dateOptions?.length===1 && /^(?:si|si esa fecha|correcto|esa fecha)$/.test(value)){
    const date=draft.dateOptions[0];
    if(isCalendarDate(date)&&date>=localDateKey(reference))return {kind:'action',topic:'calendario',action:draft.action,resume:true,args:{date}};
    return {kind:'reply',topic:'calendario',text:'La fecha propuesta ya pasó. ¿Qué fecha futura quieres usar?'};
  }
  if(/[\n;“”"«»]/.test(value) || /\b(?:no|pero|excepto|cada|si|o|mejor|antes|despues|prioridad|urgente|tambien|sin repetir)\b/.test(value.replace('antes de ayer','anteayer')))return null;
  if(/^(?:que (?:dia|fecha|mes|ano) (?:es|estamos)(?: hoy)?|a que dia estamos|que hora es(?: ahora)?)$/.test(value))return {kind:'reply',topic:'calendario',text:`Es ${weekdays[reference.getDay()]} ${dateLabel(localDateKey(reference))}, ${clock(reference)}.`};
  const read=value.match(readPrefix);
  const command=!read&&value.match(/^(?:agendame|agenda|ponme|recuerdame|programame|programa|apuntame|anota|avisame)\s+/);
  const edit=!read&&value.match(/^(?:reagenda|mueve|cambia|reprograma|pasa|pasalo)\s+/);
  const dateDraft=!read&&!command&&!edit&&draft?.missingField==='date';
  if(!read&&!command&&!edit&&!dateDraft)return null;
  const start=(read||command||edit)?.[0].length??0;
  let body=value.slice(start), timeResult, daypart;
  const parts=command&&!draft?reminderParts(raw.slice(start),body):null;
  if(command&&!draft&&!parts&&asStatement.test(body))return null;
  if(read){
    const period=body.trim().match(new RegExp(`^(?:(?:la|el) )?(?:esta semana|semana pasada|${nextWeek}|este mes|mes (?:pasado|que viene|siguiente)|proximo mes)$`));
    if(period){
      const offset=monthOffset(period[0]);
      const range=period[0].includes('semana')?weekRange(addDay(reference,offset*7)):{start:monthDate(reference,offset,1),end:monthDate(reference,offset)};
      return {kind:'tasks',topic:'calendario',args:{dateFrom:range.start,dateTo:range.end,status:/\bpendientes\b/.test(read[0])?'pending':'all'}};
    }
  }
  if(read){
    const part=body.match(/\s(?:en|por) la (manana|tarde|noche|madrugada)$/);
    if(part&&!/\ba las?\b/.test(body)){
      daypart={manana:['06:00','12:00'],tarde:['12:00','19:00'],noche:['19:00','24:00'],madrugada:['00:00','06:00']}[part[1]];
      body=body.slice(0,part.index);
    }
  }
  const timePart=body.match(timeTail);
  if(!parts&&timePart&&clockMarker.test(timePart[1])){
    timeResult=parseTime(timePart[1]);body=body.slice(0,timePart.index).trim();
  }
  let found=body.match(dateTail)??(command?body.match(dateHead):null);
  if((read||dateDraft)&&(!found||found.index>0)&&/^el \d{1,2}[/.]/.test(body)){
    const simple=body.slice(3).match(dateTail);
    if(simple?.index===0){found=[body,simple[1]];found.index=0;}
  }
  if(!found&&!parts)return null;
  const leading=!parts&&found.index===0&&found[0].length<body.length;
  const labelOffset=leading?found[0].length:0;
  const preceding=parts?fold(parts.title):(leading?body.slice(labelOffset):body.slice(0,found.index)).trim();
  if((read||dateDraft)&&preceding)return null;
  if((command||edit)&&(ambiguousName.test(preceding)||/\b(?:y|nota|contacto|a las?|el dia|este mes|mes pasado|mes siguiente|mes que viene)\b/.test(preceding)))return null;
  const input=parts?.day??found[1];
  if(parts)timeResult=parts.time;
  if(command&&input==='manana'&&/\b(?:doctor|doctora|senor|senora|profesor|profesora)$/.test(preceding))return null;
  if((command||edit)&&/^\d{1,2}$/.test(input))return null;
  if(command&&(leading||parts)&&/^(?:el (?:dia )?|dia )?\d{1,2}$/.test(input)&&/^(?:de|del)\b/.test(preceding))return null;
  // Let the existing parser retain its handling of simple relative phrases and person mentions.
  if(!read&&!dateDraft&& !/\d|\b(?:mes|pasado|proxim[oa]|siguiente|viene|ayer|anteayer|ultimo)\b/.test(input)&&!timeResult&&!parts?.wrapped)return null;
  if((command||edit)&&draft)return null;
  const resolved=resolveCalendarDate(input,reference,{read:!!read});
  if(!resolved)return null;
  if(command&&/\bcon\b/.test(preceding)){
    if(resolved.issue)return {kind:'reply',topic:'calendario',text:questionFor(resolved,reference)+' Dime también a quién quieres vincular, si aplica.'};
    return null;
  }
  if(read){
    if(resolved.issue)return {kind:'reply',topic:'calendario',text:questionFor(resolved,reference)};
    if(timeResult?.issue)return {kind:'reply',topic:'calendario',text:'¿A qué hora exacta quieres que consulte la agenda?'};
    return {kind:'tasks',topic:'calendario',args:{dateFrom:resolved.date,dateTo:resolved.date,status:/\bpendientes\b/.test(read[0])?'pending':'all'},times:timeResult?.times??(timeResult?.time?[timeResult.time]:undefined),daypart};
  }
  if(edit){
    if(resolved.issue)return {kind:'reply',topic:'calendario',text:questionFor(resolved,reference)+' No moví la tarea.'};
    return null;
  }
  const action=dateDraft?draft.action:'crear_tarea';
  if(!action.endsWith('_tarea'))return null;
  const title=parts?.title??(command&&preceding?raw.slice(start+labelOffset,start+labelOffset+preceding.length).replace(/,\s*$/,''):'');
  const args={...(title?{title}:{}),...(timeResult?.time?{time:timeResult.time}:{})};
  const plan={kind:'action',topic:'calendario',action,args,resume:!!dateDraft,times:timeResult?.times};
  if(resolved.issue){
    plan.args.aclarar='date';
    plan.dateOptions=resolved.options??[];
    plan.dateQuestion=questionFor(resolved,reference);
    return plan;
  }
  args.date=resolved.date;
  if(timeResult?.times)args.aclarar='time';
  if(timeResult?.issue || (args.time&&args.date===localDateKey(reference)&&args.time<=clock(reference))){
    const passed=!!args.time;
    delete args.time;args.aclarar='time';
    plan.timeQuestion=passed?`Hoy son las ${clock(reference)}; esa hora ya pasó. ¿A qué hora futura quieres que te avise?`
      :timeResult.issue==='midnight'?'¿Te refieres al inicio de ese día o a la medianoche siguiente? Escribe la fecha exacta y 00:00.':'Esa hora no es válida. ¿A qué hora exacta quieres que te avise?';
  }
  return plan;
}
