const validUnitNumber=value=>Number.isInteger(Number(value))&&Number(value)>0?Number(value):null;

export function unitStoreKey(number){
  const valid=validUnitNumber(number);
  return valid===null?'':`emily-spelling.unit-${String(valid).padStart(2,'0')}.v1`;
}

export function requestedUnit(search,registry){
  const raw=new URLSearchParams(search).get('unit');
  if(raw===null)return null;
  const number=validUnitNumber(raw);
  if(number===null)return null;
  return registry?.units?.find(entry=>entry.number===number)||null;
}

export function summarizeProgress(progress={},wordCount=0,wordIds=[]){
  const allowed=new Set(Array.isArray(wordIds)?wordIds:[]);
  const records=Object.entries(progress||{}).filter(([id,record])=>(!allowed.size||allowed.has(id))&&record&&typeof record==='object').map(([,record])=>record);
  const attempted=records.filter(record=>Number(record.attempts)>0).length;
  const latestCorrect=records.filter(record=>record.lastCorrect===true).length;
  const attempts=records.reduce((total,record)=>total+(Number(record.attempts)||0),0);
  const total=Math.max(0,Number(wordCount)||0);
  return {attempted,latestCorrect,attempts,total,percent:total?Math.min(100,Math.round(latestCorrect/total*100)):0};
}

export function filterCatalog(units,{query='',status='all'}={}){
  const needle=String(query).trim().toLocaleLowerCase();
  return (units||[]).filter(entry=>{
    if(status==='available'&&!entry.available)return false;
    if(status==='pending'&&entry.available)return false;
    if(!needle)return true;
    const topic=entry.topic||{};
    return `unit ${entry.number} 단원 ${entry.number} ${topic.en||''} ${topic.ko||''}`.toLocaleLowerCase().includes(needle);
  });
}

export function chooseResumeUnit(units,lastUnit,defaultUnit){
  const available=(units||[]).filter(entry=>entry.available);
  if(!available.length)return null;
  const last=validUnitNumber(lastUnit);
  return available.find(entry=>entry.number===last)
    || available.filter(entry=>entry.progress?.attempts>0).sort((a,b)=>(b.progress?.attempts||0)-(a.progress?.attempts||0))[0]
    || available.find(entry=>entry.number===defaultUnit)
    || available[0];
}

