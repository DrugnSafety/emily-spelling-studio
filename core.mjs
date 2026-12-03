const NAMES = {a:'a',ay:'a',aye:'a',b:'b',bee:'b',be:'b',c:'c',see:'c',sea:'c',d:'d',dee:'d',e:'e',ee:'e',f:'f',ef:'f',g:'g',gee:'g',h:'h',aitch:'h',haitch:'h',i:'i',eye:'i',j:'j',jay:'j',k:'k',kay:'k',l:'l',el:'l',ell:'l',m:'m',em:'m',n:'n',en:'n',o:'o',oh:'o',p:'p',pee:'p',q:'q',cue:'q',queue:'q',r:'r',ar:'r',are:'r',s:'s',ess:'s',t:'t',tee:'t',u:'u',you:'u',v:'v',vee:'v',w:'w',x:'x',ex:'x',y:'y',why:'y',z:'z',zee:'z',zed:'z'};

// Parse without the expected answer. Never repair a transcript toward the answer.
export function parseSpelling(raw, mode='typed') {
  const text = String(raw).trim().toLowerCase();
  if (!text || text.length > 200) return {ok:false,reason:'empty'};
  if (mode === 'typed' && /^[a-z](?:\s+[a-z])+$/.test(text)) return {ok:true,letters:text.replace(/\s+/g,'')};
  if (mode === 'typed' && /^[a-z]+(?:[ -][a-z]+)*$/.test(text)) return {ok:true,letters:text};
  const tokens = text.replace(/double[ -]+u\b/g, 'w').replace(/[.,;:!?'"-]/g,' ').split(/\s+/).filter(Boolean);
  let letters='';
  for (let i=0;i<tokens.length;i++) {
    if (tokens[i]==='space' || tokens[i]==='hyphen' || tokens[i]==='dash') {letters+=tokens[i]==='space'?' ':'-';continue;}
    if (tokens[i]==='double' && NAMES[tokens[i+1]]) {letters+=NAMES[tokens[++i]].repeat(2);continue;}
    if (!NAMES[tokens[i]]) return {ok:false,reason:'letters-required'};
    letters+=NAMES[tokens[i]];
  }
  return letters ? {ok:true,letters} : {ok:false,reason:'letters-required'};
}

export function evaluateSpelling(raw, expected, mode='typed') {
  const result=parseSpelling(raw,mode);
  return {...result,correct:result.ok && result.letters===expected.toLowerCase()};
}

export function updateProgress(previous, word, correct, now=Date.now()) {
  const old=previous[word] || {};
  const streak=correct ? Math.min(6,(Number(old.streak)||0)+1) : 0;
  return {...previous,[word]:{attempts:(Number(old.attempts)||0)+1,correct:(Number(old.correct)||0)+(correct?1:0),streak,lastCorrect:correct,lastAttempt:now,due:now+(correct?[1,3,7,14,30,60][streak-1]*86400000:600000)}};
}

export function selectWords(words, scope='all', progress={}, now=Date.now()) {
  if(scope==='core') return words.filter(w=>w.core);
  if(scope==='extend') return words.filter(w=>!w.core);
  if(scope==='review') return words.filter(w=>progress[w.id] && (progress[w.id].lastCorrect===false || progress[w.id].due<=now));
  return [...words];
}

export function voiceScore(voice,lang='en-US') {
  if(!voice || voice.lang?.split('-')[0]!==lang.split('-')[0]) return -Infinity;
  if(/albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox/i.test(voice.name)) return -Infinity;
  return (voice.lang===lang?100:0)+(/natural|neural|enhanced|premium/i.test(voice.name)?60:0)+(/samantha|ava|allison|google|microsoft|yuna/i.test(voice.name)?35:0)+(voice.localService?5:0);
}

export function searchVoices(voices,query='',language='en-US') {
  const terms=String(query).toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return voices.filter(voice=>{
    if(voice.provider==='browser' && !Number.isFinite(voiceScore({name:voice.name,lang:voice.language},language)))return false;
    if(voice.language && voice.language.split('-')[0]!==language.split('-')[0])return false;
    const text=[voice.name,voice.id,voice.language,voice.gender,voice.style,voice.description,voice.provider].filter(Boolean).join(' ').toLocaleLowerCase();
    return terms.every(term=>text.includes(term));
  });
}

export function cleanProgress(value, words) {
  if(!value || typeof value!=='object' || Array.isArray(value)) return {};
  const clean={};
  for(const w of words) {const p=value[w.id];if(p && Number.isFinite(p.attempts) && p.attempts>=0 && Number.isFinite(p.correct) && p.correct>=0 && p.correct<=p.attempts && typeof p.lastCorrect==='boolean') clean[w.id]={attempts:Math.floor(p.attempts),correct:Math.floor(p.correct),streak:Math.min(6,Math.max(0,Number(p.streak)||0)),lastCorrect:p.lastCorrect,lastAttempt:Number(p.lastAttempt)||0,due:Number(p.due)||0};}
  return clean;
}

// Discard delayed recognition after a learner changes the word or page.
export function createTranscriptGate() {
  let generation=0,controller;
  function cancel(){generation++;controller?.abort();}
  async function run(load,commit){
    cancel();const token=generation;controller=new AbortController();const signal=controller.signal;
    try{const result=await load(signal);if(token===generation&&!signal.aborted){commit(result);return true;}return false;}
    catch(error){if(signal.aborted||token!==generation)return false;throw error;}
  }
  return {cancel,run};
}
