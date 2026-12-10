const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

export function searchNotes(notes,query='',limit=8){
  const ignored=new Set(['de','del','el','en','la','las','los','mi','mis','nota','notas','sobre','un','una','y']);
  const terms=fold(query).split(/[^a-z0-9]+/).filter(term=>term&&!ignored.has(term));
  return notes.map(note=>{
    const title=fold(note.title),content=fold(note.content);
    const matches=terms.every(term=>title.includes(term)||content.includes(term));
    const score=terms.reduce((total,term)=>total+(title.includes(term)?3:0)+(content.includes(term)?1:0),0);
    return{note,matches,score};
  }).filter(result=>!terms.length||result.matches).sort((a,b)=>b.score-a.score||String(b.note.updatedAt||'').localeCompare(String(a.note.updatedAt||''))).slice(0,limit).map(({note})=>publicNote(note,terms));
}

export function publicNote(note,terms=[]){
  const content=String(note.content||'');
  // Keep offsets in the original text even when it contains decomposed accents.
  let matchIndex=0;
  if(terms.length)for(const word of content.matchAll(/\S+/gu)){
    if(terms.some(term=>fold(word[0]).includes(term))){matchIndex=word.index;break}
  }
  const start=Math.max(0,matchIndex-100);
  const end=start+1200;
  const snippetEnd=start+230;
  return{id:note.id,title:note.title,content:content.slice(start,end),
    excerpt:(start?'…':'')+content.slice(start,snippetEnd).trim()+(content.length>snippetEnd?'…':''),
    contentTruncated:start>0||content.length>end,updatedAt:note.updatedAt};
}
