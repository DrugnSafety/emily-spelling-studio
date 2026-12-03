import {evaluateSpelling,updateProgress,selectWords,voiceScore,searchVoices,cleanProgress,createTranscriptGate} from './core.mjs?v=d23feed813b2';
import {learningWord,learningIpa,learningStress,focusText} from './learning.mjs?v=d23feed813b2';
import {compareHeardWords,recordingToWav} from './speech-practice.mjs?v=d23feed813b2';
import {buildDotBrief} from './dot-brief.mjs?v=d23feed813b2';
import {chooseResumeUnit,filterCatalog,requestedUnit,summarizeProgress,unitStoreKey} from './catalog.mjs?v=d23feed813b2';

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bi=(en,ko,tag='span')=>`<${tag}>${esc(en)}<small lang="ko">${esc(ko)}</small></${tag}>`;
const labels=[['home','⌂','My classroom','나의 교실'],['words','Aa','Word library','단어 도서관'],['patterns','↔','Word patterns','단어의 규칙'],['spell','✎','Spelling practice','철자 연습'],['speak','♫','Say it together','문장 따라 말하기'],['workbook','▤','Workbook','교과서 문제'],['progress','◔','My progress','나의 학습 기록']];
let unit,registry,progress={},config={speechProviders:[],transcription:false,pronunciationAssessment:false},page='catalog',scope='all',search='',queue=[],position=0,answered=false,answerMode='typed',recording=null,recognition=null,audio=null,audioURL=null,speechGeneration=0,phraseIndex=0,phraseWord=0,storageOK=true;
let settings={provider:'browser',rate:.85,voice:'',style:'clear',publisherFirst:true,selections:{}},lastResult=null;
let voiceCatalog=[],voiceRequest=0,sortPosition=0,speechAbort=null;
let STORE='emily-spelling.unit-07.v1';
let catalogQuery='',catalogStatus='all',catalogDetails=new Map();
const LAST_UNIT='emily-spelling.last-unit';
const transcriptGate=createTranscriptGate();
let inputGeneration=0;
const assessmentGate=createTranscriptGate();
let assessmentTarget=null,assessmentBlob=null,assessmentURL=null;
function cancelInput(){inputGeneration++;transcriptGate.cancel();const previous=recognition;recognition=null;previous?.abort();}
function sourceLabel(ex){return ex.source==='textbook-p36'?'TEXTBOOK p.36 · 교과서':ex.source==='textbook'?`TEXTBOOK p.${ex.sourcePage} · 교과서`:'PRACTICE · 추가 표현';}
try{settings={...settings,...JSON.parse(localStorage.getItem('emily-spelling.voice')||'{}')};}catch{}
function save(){try{localStorage.setItem(STORE,JSON.stringify(progress));}catch{storageOK=false;toast('Progress could not be saved. · 학습 기록을 저장하지 못했어요.');}}
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('visible'),4500);}
function stopSound(){speechGeneration++;speechAbort?.abort();speechAbort=null;try{speechSynthesis.cancel();}catch{}if(audio){audio.pause();audio=null;}if(audioURL){URL.revokeObjectURL(audioURL);audioURL=null;}if($('#audio-announcement'))$('#audio-announcement').textContent='';}
async function speak(text,lang='en-US',originalURL='',forceOriginal=false){
  stopSound();const generation=speechGeneration;
  const setStatus=t=>{if(generation!==speechGeneration)return;for(const el of [$('#voice-status')||$('#audio-announcement'),$('#settings-dialog').open?$('#voice-preview-status'):null])if(el)el.textContent=t;};
  async function play(url){if(generation!==speechGeneration)return;const player=new Audio(url);audio=player;player.playbackRate=Number(settings.rate)||.85;player.onended=()=>setStatus('Ready to listen · 들을 준비가 됐어요');player.onerror=()=>setStatus('Playback failed. Try again. · 재생에 실패했어요. 다시 시도하세요.');await player.play();if(generation!==speechGeneration){player.pause();return;}setStatus('Playing · 재생 중');}
  if(originalURL&&(settings.publisherFirst||forceOriginal)){try{await play(originalURL);return;}catch{setStatus('Original audio unavailable. Trying another voice. · 다른 음성으로 들려줄게요.');toast('Original recording unavailable. Using your selected voice. · 원본 녹음을 재생하지 못해 선택한 음성으로 읽어요.');}}
  if(generation!==speechGeneration)return;
  if(settings.provider!=='browser'){
    const controller=new AbortController();speechAbort=controller;
    try{const response=await fetch('/api/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,lang,provider:settings.provider,voiceId:settings.selections?.[`${settings.provider}:${lang}`]||undefined,style:settings.style}),signal:controller.signal});if(!response.ok)throw Error('unavailable');const blob=await response.blob();if(generation!==speechGeneration)return;audioURL=URL.createObjectURL(blob);await play(audioURL);return;}
    catch{if(controller.signal.aborted||generation!==speechGeneration)return;toast('Using the device voice. · 기기 음성으로 재생해요.');}
    finally{if(speechAbort===controller)speechAbort=null;}
  }
  if(!('speechSynthesis' in window)){toast('Audio is unavailable. Open the publisher lesson. · 출판사 수업에서 발음을 들어보세요.');return;}
  let voices=speechSynthesis.getVoices();
  if(!voices.length){await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;speechSynthesis.removeEventListener('voiceschanged',finish);resolve();};speechSynthesis.addEventListener('voiceschanged',finish);setTimeout(finish,700);});voices=speechSynthesis.getVoices();}
  if(generation!==speechGeneration)return;
  const preferred=voices.find(v=>v.voiceURI===(settings.selections?.[`browser:${lang}`]||settings.voice) && Number.isFinite(voiceScore(v,lang)));
  const voice=preferred || voices.filter(v=>Number.isFinite(voiceScore(v,lang))).sort((a,b)=>voiceScore(b,lang)-voiceScore(a,lang))[0];
  if(!voice){toast('No matching voice is installed. Check Voice settings. · 해당 언어 음성을 설치하거나 음성 설정을 확인하세요.');return;}
  const utterance=new SpeechSynthesisUtterance(text);utterance.lang=lang;utterance.voice=voice;utterance.rate=(Number(settings.rate)||.85)*(settings.style==='gentle'?.9:1);utterance.pitch=settings.style==='expressive'?1.08:1;utterance.onend=()=>setStatus('Ready to listen · 들을 준비가 됐어요');utterance.onerror=()=>setStatus('Try another voice. · 다른 음성을 선택하세요.');speechSynthesis.speak(utterance);setStatus(`${voice.name} · ${lang} · 기기 음성`);
}
function heading(kicker,en,ko,extra=''){return `<div class="page-heading"><div><p class="eyebrow">${kicker}</p><h1>${esc(en)}</h1><p class="page-intro" lang="ko">${esc(ko)}</p></div>${extra}</div>`;}
function publisherLink(){const url=unit.publisherResource?.url;return url&&/^https:\/\//.test(url)?`<a class="book-link" href="${esc(url)}" target="_blank" rel="noopener">↗ ${bi('Open textbook audio','교과서 원본 발음 듣기')}</a>`:'';}
function current(){return queue[position];}
function startSession(nextScope=scope){if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}scope=nextScope;queue=selectWords(unit.words,scope,progress);position=0;answered=false;answerMode='typed';page='spell';render();}
function navigate(next){if(next==='catalog'){showCatalog();return;}if(!unit)return;if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}stopSound();recognition?.abort();page=next;if(next==='spell'&&!queue.length){queue=selectWords(unit.words,scope,progress);position=0;}render();}
function filters(){const core=unit.words.filter(w=>w.core).length,extra=unit.words.length-core;return `<div class="filters">${[['all',`All ${unit.words.length}`,`전체 ${unit.words.length}개`],['core',`Core ${core}`,`기본 ${core}개`],['extend',`Extra ${extra}`,`확장 ${extra}개`],['review','Review','복습']].map(([id,en,ko])=>`<button class="filter-chip ${scope===id?'active':''}" data-scope="${id}">${en} <span lang="ko">${ko}</span></button>`).join('')}</div>`;}
function storedProgress(number,wordCount,wordIds){
 let saved={};
 try{saved=JSON.parse(localStorage.getItem(unitStoreKey(number))||'{}');}catch{storageOK=false;}
 return summarizeProgress(saved,wordCount,wordIds);
}
function catalogEntries(){
 return registry.units.map(entry=>{
  const detail=catalogDetails.get(entry.number)||{};
  const wordCount=entry.wordCount??detail.words?.length??0;
  const wordIds=entry.wordIds||detail.words?.map(word=>word.id)||[];
  return {...entry,topic:entry.topic||detail.topic||{},sourcePages:entry.sourcePages||detail.sourcePages||[],wordCount,wordIds,progress:storedProgress(entry.number,wordCount,wordIds)};
 });
}
function savedLastUnit(){try{return localStorage.getItem(LAST_UNIT);}catch{storageOK=false;return null;}}
function catalogCard(entry){
 const topic=entry.topic||{},pages=entry.sourcePages?.length?`Pages ${entry.sourcePages.join(', ')} · ${entry.sourcePages.join(', ')}쪽`:'Textbook lesson · 교과서 수업';
 const progress=entry.progress||summarizeProgress({},entry.wordCount,entry.wordIds);
 const status=entry.available?progress.attempts?'Continue · 이어서':'Ready · 학습 가능':'Coming later · 준비 중';
 return `<article class="catalog-card ${entry.available?'available':'pending'}">
  <div class="catalog-card-top"><span class="unit-number">${String(entry.number).padStart(2,'0')}</span><span class="catalog-status">${status}</span></div>
  <p class="eyebrow">UNIT ${entry.number} · ${entry.number}단원</p>
  <h2>${esc(topic.en||'Spelling & Word Study')}<small lang="ko">${esc(topic.ko||'철자와 단어 학습')}</small></h2>
  <p class="catalog-meta">${entry.wordCount?`${entry.wordCount} words · 단어 ${entry.wordCount}개`:'Lesson materials · 학습 자료'}<span>${esc(pages)}</span></p>
  ${entry.available?`<div class="catalog-progress" aria-label="${progress.percent}% latest correct · 최근 정답 ${progress.percent}%"><span style="width:${progress.percent}%"></span></div><p class="catalog-progress-label"><b>${progress.latestCorrect}/${progress.total||entry.wordCount||0}</b> latest correct · 최근 정답 <span>${progress.percent}%</span></p><button class="primary" data-unit-card="${entry.number}">${progress.attempts?'Continue unit · 이어서 학습':'Start unit · 학습 시작'} →</button>`:`<p class="catalog-pending">This chapter will appear after its lesson data is published.<small lang="ko">학습 자료가 발행되면 이 단원을 열 수 있어요.</small></p><button class="secondary" disabled>Coming later · 준비 중</button>`}
 </article>`;
}
function catalogPage(){
 const entries=catalogEntries(),visible=filterCatalog(entries,{query:catalogQuery,status:catalogStatus});
 const available=entries.filter(entry=>entry.available),resume=chooseResumeUnit(entries,savedLastUnit(),registry.defaultUnit);
 const latestCorrect=entries.reduce((sum,entry)=>sum+(entry.progress?.latestCorrect||0),0),words=available.reduce((sum,entry)=>sum+(entry.wordCount||0),0);
 return `<section class="catalog-hero"><div><p class="eyebrow">EMILY'S SPELLING COURSE · 에밀리의 철자 과정</p><h1>Choose today’s chapter.<small lang="ko">오늘 배울 단원을 골라요.</small></h1><p>Explore every chapter from one learning path. Your progress stays separate in each unit.<small lang="ko">한 화면에서 모든 단원을 살펴봐요. 학습 기록은 단원별로 따로 저장돼요.</small></p><div class="button-row">${resume?`<button class="primary" data-unit-card="${resume.number}">Resume Unit ${resume.number} · ${resume.number}단원 이어서 →</button>`:''}<span class="catalog-save-note">Saved in this browser · 이 브라우저에 저장</span></div></div><div class="catalog-summary" aria-label="Course summary · 과정 요약"><div><strong>${available.length}</strong><span>chapters ready<small lang="ko">학습 가능 단원</small></span></div><div><strong>${words}</strong><span>words published<small lang="ko">발행된 단어</small></span></div><div><strong>${latestCorrect}</strong><span>latest correct<small lang="ko">최근 정답 단어</small></span></div></div></section>
 <section class="catalog-section"><div class="catalog-section-heading"><div><p class="eyebrow">COURSE LIBRARY · 전체 과정</p><h2>All chapters <small lang="ko">전체 단원</small></h2></div><p>${visible.length} shown · ${visible.length}개 표시</p></div>
 <div class="catalog-toolbar"><label class="catalog-search"><span class="visually-hidden">Search chapters · 단원 검색</span><input id="catalog-search" type="search" value="${esc(catalogQuery)}" placeholder="Search topic or unit · 주제 또는 단원 검색"></label><div class="filters" aria-label="Filter chapters · 단원 필터">${[['all','All · 전체'],['available','Ready · 학습 가능'],['pending','Coming later · 준비 중']].map(([id,label])=>`<button class="filter-chip ${catalogStatus===id?'active':''}" data-catalog-status="${id}">${label}</button>`).join('')}</div></div>
 <div class="catalog-grid">${visible.map(catalogCard).join('')||empty('No chapters match your search.','검색 결과가 없어요.')}</div></section>`;
}
function home(){
 const done=Object.values(progress).filter(x=>x.lastCorrect).length;
 const presentation=unit.presentation||{},hero=presentation.hero||{title:{en:unit.topic.en,ko:unit.topic.ko},intro:unit.overview},family=unit.families.find(f=>f.id===hero.exampleFamily)||unit.families[0],grouped=Boolean(unit.spellingGroups),hasFamilies=unit.families.length>0;
 return heading('YOUR CLASSROOM · 나의 교실','Hi Emily, let’s discover words.','에밀리, 단어에 숨은 규칙을 찾아볼까요?',`<span class="pill">Unit ${String(unit.number).padStart(2,'0')} · 단원 ${unit.number}</span>`)+
 `<section class="hero"><div class="hero-copy"><span class="pill">THIS WEEK · 이번 주</span><h2>${esc(hero.title.en)}</h2><p class="hero-ko" lang="ko">${esc(hero.title.ko)}</p><p>${esc(hero.intro.en)}<br><span lang="ko">${esc(hero.intro.ko)}</span></p><div class="hero-tags"><span>${unit.words.filter(w=>w.core).length} core words · 기본 단어</span><span>${unit.words.filter(w=>!w.core).length} extra words · 확장 단어</span></div><button class="primary" data-start="core">Start my lesson <span lang="ko">수업 시작</span> →</button></div>${family?`<div class="hero-art" aria-label="${esc(family.base)} → ${esc(family.derived)}"><span class="decor-star">✦</span><div class="letter-disc">${unit.number===8?'əl<span>al · el</span>il · le':unit.number===7?'a<span>e</span>i':`Unit<span>${unit.number}</span>`}</div><div class="orbit-word">${esc(family.base)}<small>${esc(family.baseIPA)}</small></div><span class="pair-arrow">${grouped?'↔':'↓'}</span><div class="orbit-word derived">${esc(family.derived)}<small>${esc(family.derivedIPA)}</small></div><p lang="ko">${esc(unit.topic.ko)}</p></div>`:`<div class="hero-art" aria-label="${esc(unit.topic.en)}"><div class="letter-disc">Unit<span>${unit.number}</span></div><div class="orbit-word">${learningWord(unit.words[0],unit)}<small>${learningIpa(unit.words[0],unit)}</small></div><p lang="ko">${esc(unit.topic.ko)}</p></div>`}</section>`+
 `<div class="stat-strip"><div class="stat-item"><strong>${unit.words.length}</strong>${bi('words to discover','배울 단어')}</div><div class="stat-item"><strong>${grouped?unit.spellingGroups.length:hasFamilies?unit.families.length:unit.lessons.length+(unit.contrasts?.length||0)}</strong>${grouped?bi('spelling endings','끝 철자'):hasFamilies?bi('word families','단어 가족'):bi('learning points','학습 포인트')}</div><div class="stat-item"><strong>${unit.words.length*3}</strong>${bi('example sentences','연습 문장')}</div><div class="stat-item"><strong>${done}<em>/${unit.words.length}</em></strong>${bi('spelled correctly','최근 철자 정답')}</div></div>`+
 `<div class="home-grid"><section><div class="section-heading"><h2>Your learning steps <small lang="ko">오늘의 학습 순서</small></h2><span class="section-subtitle">Go at your pace · 천천히 해도 괜찮아요</span></div><div class="lesson-grid">${[['words','01','Aa','Meet the words','단어와 친해져요','Listen, read, and learn each meaning.','발음을 듣고 뜻을 배워요.','lavender'],['patterns','02','↔','Explore the word pattern','단어의 규칙을 찾아요',grouped?`Sort words by their ${unit.spellingGroups.length} endings.`:hasFamilies?`Compare ${unit.families.length} pairs, side by side.`:'Explore this unit’s spelling and sound patterns.',grouped?`끝 철자 ${unit.spellingGroups.length}가지로 분류해요.`:hasFamilies?`단어 가족 ${unit.families.length}쌍을 비교해요.`:'이 단원의 철자와 소리 규칙을 배워요.','peach'],['spell','03','✎','Try a spelling check','철자를 말해 보세요','Hear a clue. Say each letter.','뜻과 발음을 듣고 철자를 말해요.','mint'],['speak','04','♫','Make the words yours','문장으로 말해요','Listen and repeat three expressions.','표현 3개를 듣고 따라 말해요.','yellow']].map(([id,num,icon,en,ko,desc,kdesc,color])=>`<button class="lesson-card ${color}" data-page="${id}"><div class="lesson-meta"><span>STEP ${num}</span><span class="mini-arrow">↗</span></div><span class="lesson-icon">${icon}</span><h3>${en}<small lang="ko">${ko}</small></h3><p>${desc}<small lang="ko">${kdesc}</small></p></button>`).join('')}</div></section><aside class="side-stack"><section class="small-card"><p class="eyebrow">A LITTLE EVERY DAY · 매일 조금씩</p><h3>Your week of words<small lang="ko">이번 주 학습 안내</small></h3><div class="daily-track">${(presentation.weeklyPlan||[{en:'Meet core words',ko:'기본 단어 배우기'},{en:'Explore word patterns',ko:'단어 규칙 배우기'},{en:'Spell and say sentences',ko:'철자와 문장 연습'},{en:'Review tricky words',ko:'어려운 단어 복습'}]).map(({en,ko},i)=>{const n=i+1;return `<div class="track-row"><span class="track-num">${n}</span>${bi(en,ko,'p')}</div>`;}).join('')}</div></section><section class="small-card dot-card"><span class="tiny-star">✦</span><h3>A study buddy, on call<small lang="ko">Dot과 대화하며 배워요</small></h3><p>Let Dot guide your spelling practice.<small lang="ko">수업 지침을 복사해 Dot에게 전달하세요.</small></p><button class="secondary" data-dot>Meet Dot · Dot 연결 →</button></section><section class="small-card"><h3>From your textbook<small lang="ko">교과서와 함께</small></h3><p>Spelling Connections · Grade 5<br>Unit ${unit.number} · ${esc(unit.topic.en)}<small lang="ko">${esc(unit.topic.ko)}</small></p>${publisherLink()}<p class="hint">Pages ${unit.sourcePages.join(', ')} supplied.<small lang="ko">제공한 ${unit.sourcePages.join(', ')}쪽을 사용했어요.</small></p></section></aside></div>`;
}
function publisherSentenceCard(w){
 const published=w.publisherSentence;
 if(published){const exact=published.en===w.examples[0].en;
  return `<div class="word-examples publisher-sentence"><span class="source-tag">${exact?sourceLabel(w.examples[0]):'PUBLISHER ONLINE · 출판사 온라인 문장'}</span><p>${esc(published.en)}</p><small lang="ko">${esc(published.ko)}</small><button class="secondary" data-publisher-sentence="${esc(w.id)}">▶ Sentence audio · 출판사 문장 듣기</button>${!exact&&w.core?`<details><summary>Textbook p.${w.examples[0].sourcePage} sentence · 교과서 문장</summary><p>${esc(w.examples[0].en)}</p><p lang="ko">${esc(w.examples[0].ko)}</p><p class="hint">The online recording uses a different sentence.<small lang="ko">온라인 녹음은 위에 표시한 별도 문장을 읽어요.</small></p><button class="subtle" data-example="${esc(w.id)}:0">▶ Read book sentence · 교과서 문장 읽기</button></details>`:''}</div>`;
 }
 return `<div class="word-examples"><p>${esc(w.examples[0].en)}</p><small lang="ko">${esc(w.examples[0].ko)}</small><button class="secondary" data-example="${esc(w.id)}:0">▶ Read sentence · 문장 읽기</button><p class="hint">Selected voice; no matching publisher recording.<small lang="ko">일치하는 출판사 녹음이 없어 선택한 음성으로 읽어요.</small></p></div>`;
}
function wordCard(w){return `<article class="word-card"><div class="word-top"><span class="word-label">${w.core?'CORE · 기본':'EXTEND · 확장'}</span><button class="sound-button" data-listen="${esc(w.id)}" aria-label="Listen to ${esc(w.word)} · 발음 듣기">▶</button></div><h2>${learningWord(w,unit)}</h2><p class="ipa">${learningIpa(w,unit)} <span>${learningStress(w,unit)}</span></p><p class="meaning-en">${esc(w.meaning.en)}</p><p class="meaning-ko" lang="ko">${esc(w.meaning.ko)}</p>${w.audio?.source&&w.audio.source!=='Publisher'?`<p class="hint"><a href="${esc(w.audio.sourceURL)}" target="_blank" rel="noopener">${esc(w.audio.source)} · 사전 음원 ↗</a></p>`:''}${publisherSentenceCard(w)}<div class="button-row"><button class="subtle" data-practice-word="${esc(w.id)}">Practice spelling · 철자 연습 →</button><button class="subtle" data-assess-word="${esc(w.id)}">Pronunciation · 발음 연습</button></div></article>`;}
function learningLegend(){return unit.spellingGroups?`<p class="learning-legend"><mark class="learning-focus learning-focus--suffix">${unit.spellingGroups.map(group=>esc(group.id)).join(' · ')}</mark> ending letters · 끝 철자 ${unit.number===8?'<mark class="learning-focus learning-focus--schwa">/əl/</mark> weak ending · 약한 끝소리 ':unit.number===9?'<mark class="learning-focus learning-focus--schwa">/ən/ · /ɚ/</mark> weak endings · 약한 끝소리 ':''}<mark class="learning-focus learning-focus--stress">ˈ / CAPITALS</mark> stress · 강세</p>`:'';}
function focusExplanation(text){return focusText(text,[...['/əl/','/ən/','/ər/','/ɚ/','/ʃən/','/jən/','/eɪ/','/dʒ/','/æ/','/ŋɡ/','/ˈkaʊnsəl/'].map(text=>({text,kind:'contrast'})),{text:'강세',kind:'stress'}]);}
function words(){const list=selectWords(unit.words,scope,progress).filter(w=>`${w.word} ${w.meaning.ko} ${w.meaning.en}`.toLowerCase().includes(search.toLowerCase()));return heading('LISTEN & DISCOVER · 듣고 배워요','Your word library','단어의 뜻과 소리를 함께 배워요.',publisherLink())+learningLegend()+`<div class="word-controls">${filters()}<input id="word-search" class="search-box" type="search" placeholder="Find a word · 단어 찾기" aria-label="Find a word · 단어 찾기" value="${esc(search)}"></div><p class="hint">The International Phonetic Alphabet (IPA) shows US pronunciation. Uppercase syllables show stress.<span lang="ko">국제 음성 기호(IPA)로 미국식 발음을 표시해요. 대문자 음절에 강세가 있어요.</span></p><div class="word-grid">${list.map(wordCard).join('')||empty('No words here yet.','아직 표시할 단어가 없어요.')}</div>`;}
function endingPractice(){
 if(!unit.spellingGroups)return '';
 const word=unit.words[sortPosition%unit.words.length];
 return `<section class="ending-practice small-card"><p class="eyebrow">ENDING PATTERNS · 끝 철자의 규칙</p><h2>Sort by spelling<small lang="ko">끝 철자로 분류해요</small></h2><p>${unit.number===8?'Hear /əl/. Look at the spelling. Choose its ending.':'Listen to the word. Look at its spelling. Choose its ending.'}<small lang="ko">${unit.number===8?'끝소리 /əl/을 들어요. 철자를 보고 끝 철자를 고르세요.':'단어를 들어요. 철자를 보고 끝 철자를 고르세요.'}</small></p><div class="ending-word"><strong>${learningWord(word,unit)}</strong><button class="sound-button" data-listen="${esc(word.id)}" aria-label="Listen · 단어 듣기">▶</button><span lang="ko">${esc(word.meaning.ko)}</span></div><div class="ending-choices">${unit.spellingGroups.map(g=>`<button class="secondary" data-ending="${esc(g.id)}">-${esc(g.id)}</button>`).join('')}</div><p id="ending-result" role="status">${sortPosition%unit.words.length+1} / ${unit.words.length} · 단어</p><button class="subtle" id="next-ending">Next word · 다음 단어 →</button><details><summary>See the ${unit.spellingGroups.length} spelling groups · 끝 철자 ${unit.spellingGroups.length}가지 보기</summary><div class="ending-groups">${unit.spellingGroups.map(g=>`<div><h3>-${esc(g.id)}</h3><p>${unit.words.filter(w=>w.ending===g.id).map(w=>learningWord(w,unit)).join(', ')}</p></div>`).join('')}</div></details></section>`;
}
function contrastCards(){return (unit.contrasts||[]).map(c=>`<article class="pair-card"><h3>${esc(c.title.en)}<small lang="ko">${esc(c.title.ko)}</small></h3><div class="pair-words">${[c.left,c.right].map(id=>{const w=unit.words.find(w=>w.id===id);return `<button class="pair-word" data-listen="${esc(w.id)}">${learningWord(w,unit)}<small>${learningIpa(w,unit)}</small><span lang="ko">${esc(w.meaning.ko)}</span></button>`;}).join('<span class="pair-arrow">↔</span>')}</div><p>${focusExplanation(c.explanation.en)}<small lang="ko">${focusExplanation(c.explanation.ko)}</small></p></article>`).join('');}
function patterns(){return heading('NOTICE THE PATTERN · 규칙을 찾아요',unit.topic.en,unit.topic.ko)+learningLegend()+`<div class="lesson-note"><p>${focusExplanation(unit.overview.en)}<small lang="ko">${focusExplanation(unit.overview.ko)}</small></p></div><div class="lesson-grid">${(unit.lessons||[]).map(l=>`<article class="small-card"><h3>${esc(l.title.en)}<small lang="ko">${esc(l.title.ko)}</small></h3><p>${focusExplanation(l.body.en)}<small lang="ko">${focusExplanation(l.body.ko)}</small></p></article>`).join('')}</div>${endingPractice()}<div class="pair-grid">${contrastCards()}${unit.families.map(f=>{const a=unit.words.find(w=>w.word===f.base),b=unit.words.find(w=>w.word===f.derived);return `<article class="pair-card"><span class="change-label">${esc(f.changeType.replaceAll('-',' '))} · ${f.changeType==='long-to-short'?'긴 모음 → 짧은 모음':f.changeType==='long-to-schwa'?'긴 모음 → 약한 모음':f.changeType==='word-pattern'?'단어의 규칙':'강세와 모음 변화'}</span><div class="pair-words"><button class="pair-word" data-listen="${esc(a.id)}">${learningWord(a,unit)}<small>${learningIpa({...a,ipa:f.baseIPA},unit)}</small><span lang="ko">${esc(a.meaning.ko)}</span></button><span class="pair-arrow">${f.changeType==='word-pattern'?'↔':'→'}</span><button class="pair-word" data-listen="${esc(b.id)}">${learningWord(b,unit)}<small>${learningIpa({...b,ipa:f.derivedIPA},unit)}</small><span lang="ko">${esc(b.meaning.ko)}</span></button></div><p>${esc(f.focus.en)}<small lang="ko">${esc(f.focus.ko)}</small></p></article>`;}).join('')}</div>`;}
function empty(en,ko){return `<div class="empty-state">${bi(en,ko,'p')}</div>`;}
function examples(w){return `<section class="word-examples result-examples"><h3>Now say it in a sentence.<small lang="ko">이제 문장으로 따라 말해요.</small></h3>${w.examples.map((ex,i)=>`<article class="example"><span class="phrase-num">${i+1}</span><div><p>${esc(ex.en)}</p><p lang="ko">${esc(ex.ko)}</p><span class="source-tag">${sourceLabel(ex)}</span></div><button class="sound-button" data-example="${esc(w.id)}:${i}" aria-label="Listen to sentence ${i+1} · 문장 듣기">▶</button></article>`).join('')}<button class="secondary" data-repeat-word="${esc(w.id)}">Repeat these sentences · 이 문장 따라 말하기 →</button></section>`;}
function spell(){const w=current();return heading('LISTEN → SPELL → SAY · 듣기 → 철자 → 문장','Let’s try one word.','단어 뜻과 발음을 듣고, 알파벳을 하나씩 말하세요.')+filters()+(!w?empty(scope==='review'?'No words are due for review. Choose another word group.':'No words are assigned here. Choose a word group to begin.',scope==='review'?'지금 복습할 단어가 없어요. 다른 단어 묶음을 선택하세요.':'현재 배정된 단어가 없어요. 단어 묶음을 선택하세요.'):`<div class="practice-layout"><section class="practice-card"><div class="lesson-meta"><span class="session-count">WORD ${position+1} OF ${queue.length} · ${position+1}/${queue.length}번째</span><span class="pill">${w.core?'Core word · 기본 단어':'Extra word · 확장 단어'}</span></div><div class="progress-bar"><span style="width:${position/queue.length*100}%"></span></div><div class="step-dots"><span class="step-dot active">1 Listen · 듣기</span><span class="step-dot ${answered?'':'active'}">2 Spell · 철자</span><span class="step-dot ${answered?'active':''}">3 Say · 문장</span></div><div class="meaning-prompt"><p class="eyebrow">YOUR CLUE · 뜻 힌트</p><h2 lang="ko">${esc(w.meaning.ko)}</h2><p>${esc(w.meaning.en)}</p></div><button class="listen-big" data-listen="${w.id}">▶ ${bi('Listen to the word','단어 발음 듣기')}</button><button class="subtle" data-meaning="${w.id}">♫ Meaning in Korean · 한국어 뜻 듣기</button><p class="voice-status" id="voice-status" role="status">Ready to listen · 들을 준비가 됐어요</p><form id="spelling-form"><label for="spelling-answer">Your spelling <span lang="ko">철자를 입력하거나 말하세요</span></label><input id="spelling-answer" class="spelling-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="a b c …" maxlength="200" ${answered?'disabled':''}>${recognitionNotice()}<p class="transcript-note" id="transcript-note">Say each letter. Confirm the transcript before you check it.<small lang="ko">알파벳을 하나씩 말하세요. 인식한 철자를 확인한 뒤 채점하세요.</small></p><p class="hint">Voice recognition may send audio to an external service.<small lang="ko">음성 인식은 외부 서비스로 음성을 전송할 수 있어요.</small></p><div class="button-row"><button type="button" class="secondary" id="spell-mic" ${answered||!hasRecognition()?'disabled':''}>● Say the letters · 철자 말하기</button><button type="submit" class="primary" ${answered?'disabled':''}>Check spelling · 철자 확인 →</button></div><div id="spelling-feedback" role="status" aria-live="polite"></div></form><details class="letter-helper"><summary>Alphabet helper · 알파벳 도움말</summary><div class="alphabet-grid">${'abcdefghijklmnopqrstuvwxyz'.split('').map(c=>`<button class="letter-key" data-letter="${c}">${c.toUpperCase()}</button>`).join('')}</div></details><div id="answer-examples"></div><div class="button-row"><button class="subtle" id="reveal-word" ${answered?'disabled':''}>Show answer · 정답 보기</button><button class="secondary" id="skip-word">Skip for now · 나중에 풀기 →</button><button class="primary ${answered?'':'hidden'}" id="next-word">Next word · 다음 단어 →</button></div></section><aside class="practice-side"><section class="small-card"><p class="eyebrow">YOUR WORD ROUTINE · 연습 순서</p><h3>Listen. Think. Spell.<small lang="ko">듣고, 생각하고, 말해요.</small></h3><div class="daily-track">${[['1','Listen to the meaning and word.','뜻과 발음을 들어요.'],['2','Say each letter clearly.','알파벳을 하나씩 말해요.'],['3','Check what the microphone heard.','인식한 철자가 맞는지 확인해요.'],['4','Repeat all three expressions.','표현 3개를 따라 말해요.']].map(([n,en,ko])=>`<div class="track-row"><span class="track-num">${n}</span>${bi(en,ko,'p')}</div>`).join('')}</div></section><section class="small-card"><h3>Need a voice partner?<small lang="ko">함께 말할 친구가 필요해요?</small></h3><button class="secondary" data-dot>Copy for Dot · Dot 지침 복사</button></section></aside></div>`);}
function speakPage(){const w=unit.words[phraseWord]||unit.words[0],ex=w.examples[phraseIndex];return heading('LISTEN & REPEAT · 듣고 따라 말해요','Make a little conversation.','단어마다 표현 3개를 듣고, 천천히 따라 말하세요.')+`<div class="word-controls"><label for="phrase-word">Choose a word · 단어 선택</label><select id="phrase-word">${unit.words.map((x,i)=>`<option value="${i}" ${i===phraseWord?'selected':''}>${esc(x.word)} · ${esc(x.meaning.ko)}</option>`).join('')}</select></div><div class="practice-layout"><section class="phrase-card"><span class="pill">${esc(w.word)} · ${esc(w.meaning.ko)}</span><div class="step-dots">${w.examples.map((_,i)=>`<button class="step-dot ${i===phraseIndex?'active':''}" data-phrase="${i}">${i+1} Sentence · 문장</button>`).join('')}</div><span class="source-tag">${sourceLabel(ex)}</span><h2>${esc(ex.en)}</h2><p class="meaning-ko" lang="ko">${esc(ex.ko)}</p><button class="listen-big" data-example="${w.id}:${phraseIndex}">▶ ${bi('Listen to the sentence','문장 듣기')}</button><p class="voice-status" id="voice-status" role="status">Ready to listen · 들을 준비가 됐어요</p><p class="hint">Voice recognition may send audio to an external service.<small lang="ko">음성 인식은 외부 서비스로 음성을 전송할 수 있어요.</small></p><div class="recorder-row"><button class="secondary" id="record-phrase">● Record my voice · 내 목소리 녹음</button><button class="secondary" id="phrase-mic" ${hasRecognition()?'':'disabled'}>♫ Check heard words · 인식한 문장 확인</button></div><button class="secondary" id="sentence-assessment">Sound and intonation · 발음·억양 연습</button><div id="record-result"></div><p class="repeat-status" id="repeat-status" role="status">Replay your recording and compare the words.<small lang="ko">녹음을 듣고 단어를 비교하세요. 발음·억양 분석은 별도 버튼으로 열어요.</small></p>${heardComparisonPanel()}<button class="primary" id="next-phrase">Next expression · 다음 표현 →</button></section><aside class="small-card"><h3>Try it in small parts.<small lang="ko">짧게 나눠서 말해 보세요.</small></h3><p>Listen once. Repeat slowly. Listen to yourself.<small lang="ko">한 번 듣고, 천천히 따라 말해요. 내 목소리도 들어요.</small></p><p class="hint">Recordings stay in this tab. They disappear when you close it.<small lang="ko">녹음은 이 탭에서만 보관해요. 탭을 닫으면 사라져요.</small></p></aside></div>`;}
function workbookContext(sourcePage){
 let html='';
 if(sourcePage===unit.writing?.sourcePage){const w=unit.writing;html+=`<section class="small-card writing-card"><h2>${esc(w.title.en)}<small lang="ko">${esc(w.title.ko)} · p.${sourcePage}</small></h2><h3>Text to proofread · 고쳐 쓸 글</h3><p class="reading-text">${esc(w.original.en)}</p><p class="reading-text" lang="ko">${esc(w.original.ko)}</p><details><summary>Compare the corrected text · 고친 글과 비교하기</summary><p class="reading-text">${esc(w.corrected.en)}</p><p class="reading-text" lang="ko">${esc(w.corrected.ko)}</p>${(w.notes||[]).map(n=>bi(n.en,n.ko,'p')).join('')}</details></section>`;}
 if(sourcePage===unit.reading?.sourcePage){const r=unit.reading;html+=`<section class="small-card reading-card"><h2>${esc(r.title.en)}<small lang="ko">${esc(r.title.ko)} · p.${sourcePage}</small></h2><p class="reading-text">${esc(r.text.en)}</p><p class="reading-text" lang="ko">${esc(r.text.ko)}</p>${r.note?bi(r.note.en,r.note.ko,'p'):''}</section>`;}
 return html;
}
function workbook(){
 let last='';const seenPages=new Set();
 return heading('PUT WORDS TO WORK · 단어를 써 봐요','Your interactive workbook','문맥을 읽고 알맞은 단어를 입력하세요.')+`<p class="lesson-note">Use the word library for help. Compare written responses with the model answer.<small lang="ko">단어 도서관에서 뜻을 찾아보세요. 서술형 답은 예시 답안과 비교하세요.</small></p><div class="exercise-list">${unit.activities.map((a,i)=>{
  const context=seenPages.has(a.sourcePage)?'':workbookContext(a.sourcePage);seenPages.add(a.sourcePage);
  const section=a.section.en!==last?`<h2 class="exercise-section">${esc(a.section.en)}<small lang="ko">${esc(a.section.ko)} · p.${a.sourcePage}</small></h2>`:'';last=a.section.en;
  const open=a.kind==='open-response';
  const prompt=a.target?esc(a.prompt.en).replace(esc(a.target),`<u>${esc(a.target)}</u>`):esc(a.prompt.en);
  const inputs=open?`<textarea class="open-response" name="response" required maxlength="1000" aria-label="Your response · 내 답"></textarea>`:a.answers.map((_,j)=>`<input class="exercise-input" name="answer${j}" autocomplete="off" spellcheck="false" aria-label="Answer ${j+1} · ${j+1}번 빈칸" placeholder="Word ${j+1} · 단어">`).join('');
  return `${context}${section}<article class="exercise-card"><span class="number-bubble">${i+1}</span><div><p>${prompt}</p><p lang="ko">${esc(a.prompt.ko)}</p>${a.target?'<p class="hint">Replace the underlined word. · 밑줄 친 단어를 바꾸세요.</p>':''}<form class="exercise-form" data-activity="${esc(a.id)}"><div class="button-row">${inputs}<button class="secondary" type="submit">${open?'Compare model · 예시 답안과 비교':'Check · 확인'}</button></div><p class="exercise-answer" role="status"></p></form><details><summary>Hint · 힌트</summary><p>${esc(a.hint.en)}<small lang="ko">${esc(a.hint.ko)}</small></p></details></div></article>`;
 }).join('')}</div>`;
}
function progressPage(){const records=Object.values(progress),attempts=records.reduce((s,p)=>s+p.attempts,0),correct=records.reduce((s,p)=>s+p.correct,0),mastered=records.filter(p=>p.lastCorrect).length;return heading('EVERY TRY COUNTS · 연습이 쌓여요','Look how far you’ve come.','최근 정답과 다음 복습 날짜를 확인하세요.',`<button class="secondary" id="export-progress">Save report · 기록 저장 ↓</button>`)+`<div class="stat-strip"><div class="stat-item"><strong>${records.length}</strong>${bi('words attempted','연습한 단어')}</div><div class="stat-item"><strong>${mastered}</strong>${bi('latest answer correct','최근 정답 단어')}</div><div class="stat-item"><strong>${attempts}</strong>${bi('spelling attempts','전체 철자 시도')}</div><div class="stat-item"><strong>${attempts?Math.round(correct/attempts*100):0}%</strong>${bi('spelling accuracy','철자 정답률')}</div></div><p class="hint">Saved only in this browser. Voice recordings are not saved.<small lang="ko">이 브라우저에만 기록을 저장해요. 음성 녹음은 저장하지 않아요.</small></p><div class="progress-table"><table><thead><tr><th>Word · 단어</th><th>Latest · 최근 결과</th><th>Tries · 시도</th><th>Review · 복습 날짜</th></tr></thead><tbody>${unit.words.map(w=>{const p=progress[w.id];return `<tr><td><b>${w.word}</b><small lang="ko">${esc(w.meaning.ko)}</small></td><td>${!p?'New · 시작 전':p.lastCorrect?'✓ Correct · 정답':'↻ Try again · 다시 연습'}</td><td>${p?.attempts||0}</td><td>${p?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(p.due):'—'}</td></tr>`;}).join('')}</tbody></table></div><div class="button-row"><button class="primary" data-start="review">Review tricky words · 복습 시작 →</button><button class="subtle" id="reset-progress">Reset progress · 학습 기록 초기화</button></div>`;}
function render(){
 cancelInput();
 const navigation=[['catalog','▦','All chapters','전체 단원'],...(page!=='catalog'&&unit?labels:[])];
 $('#navigation').innerHTML=navigation.map(([id,icon,en,ko])=>`<button data-page="${id}" class="${page===id?'active':''}" ${page===id?'aria-current="page"':''}><span class="nav-icon">${icon}</span>${bi(en,ko)}</button>`).join('');
 $('#unit').value=page==='catalog'?'':String(unit?.number||'');
 $('#audio-settings').disabled=page==='catalog';$('#dot-open').disabled=page==='catalog';
 if(page==='catalog'||!unit){
  $('#main').innerHTML=catalogPage();
  $('.footer-right').textContent=`${registry.units.length} chapters · 전체 ${registry.units.length}개 단원`;
  document.title='All chapters · Emily’s Word Studio';
  bindCatalogPage();return;
 }
 if(page!=='speak'||phraseRecordingKey!==`${STORE}:${phraseWord}:${phraseIndex}`){phraseBlob=null;if(recordingURL){URL.revokeObjectURL(recordingURL);recordingURL=null;}}
 $('#main').innerHTML=({home,words,patterns,spell,speak:speakPage,workbook,progress:progressPage}[page]||home)();
 document.title=`${labels.find(l=>l[0]===page)?.[2]||'Classroom'} · Emily’s Word Studio`;
 bindPage();
 if(page==='spell'&&answered&&lastResult?.id===current()?.id)showResult(current(),lastResult);
}
function checkAnswer(raw,reveal=false){const w=current();if(!w||answered)return;const result=evaluateSpelling(raw,w.word,answerMode);if(!reveal&&!result.ok){$('#spelling-feedback').innerHTML=`<p class="feedback retry">Say or type individual letters. Check the transcript.<small lang="ko">알파벳을 하나씩 말하거나 입력하세요. 인식한 글자를 확인하세요.</small></p>`;return;}
 answered=true;const correct=!reveal&&result.correct;progress=updateProgress(progress,w.id,correct);save();lastResult={id:w.id,correct,reveal,letters:result.letters||''};showResult(w,lastResult);
}
function showResult(w,{correct,reveal,letters}){
 $('#spelling-answer').disabled=true;$('#spelling-answer').value=letters;$('#spelling-form button[type=submit]').disabled=true;$('#spell-mic').disabled=true;$('#reveal-word').disabled=true;
 $('#spelling-feedback').innerHTML=`<div class="feedback ${correct?'success':'retry'}"><strong>${correct?'You got it! · 잘했어요!':reveal?'Let’s learn it together. · 함께 배워요.':'Good try. Let’s look again. · 다시 살펴봐요.'}</strong><h2>${esc(w.word)}</h2><p>${w.word.toUpperCase().split('').join(' · ')}</p>${!reveal?`<p>Your letters · 입력한 철자: ${esc(letters)}</p>`:''}<button class="subtle" id="hear-spelling">▶ Hear the letters · 정답 철자 듣기</button></div>`;
 $('#answer-examples').innerHTML=examples(w);$('#next-word').classList.remove('hidden');$('#hear-spelling').onclick=()=>speak(w.word.toUpperCase().split('').join('. '),'en-US');$('#answer-examples').querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>listenExample(b.dataset.example));$('#answer-examples').querySelector('[data-repeat-word]').onclick=()=>{phraseWord=unit.words.indexOf(w);phraseIndex=0;navigate('speak');};
}
function listenExample(value){const separator=value.lastIndexOf(':'),id=value.slice(0,separator),i=value.slice(separator+1),w=unit.words.find(w=>w.id===id),ex=w.examples[Number(i)];speak(ex.en,'en-US',ex.audio||'',Boolean(ex.audio));}
function listenWord(id){const w=unit.words.find(x=>x.id===id);if(w)speak(w.word,'en-US',w.audio?.word);}
function hasRecognition(){return Boolean(window.SpeechRecognition||window.webkitSpeechRecognition||config.transcription);}
function recognitionNotice(){return hasRecognition()?`<p class="hint">Confirm what the service heard. Recognition can miss words.<small lang="ko">서비스가 인식한 내용을 확인하세요. 단어를 놓칠 수 있어요.</small></p>`:`<p class="service-notice">Automatic recognition is unavailable in this browser without a connected transcription service.<small lang="ko">현재 브라우저에는 자동 인식 기능이 없어요. 전사 서비스를 연결하거나 아래에 직접 입력해 비교하세요.</small></p>`;}
function heardComparisonPanel(){return `${recognitionNotice()}<form id="heard-form"><label for="heard-text">Transcript to compare · 비교할 인식문</label><textarea id="heard-text" rows="2" maxlength="1000" placeholder="Recognition fills this box. You can also type a transcript. · 인식문을 확인하거나 직접 입력하세요."></textarea><button class="secondary" type="submit">Compare words · 단어 비교</button></form><div id="heard-result" class="heard-comparison" role="status"></div>`;}
function showHeardComparison(text){
 const expected=unit.words[phraseWord].examples[phraseIndex].en;
 const result=compareHeardWords(expected,text);
 $('#heard-text').value=text;
 $('#heard-result').innerHTML=`<h3>Words heard · 인식한 단어</h3><p>${esc(text)}</p><div class="heard-tokens">${result.alignment.map(item=>`<span class="heard-token heard-token--${item.type}">${item.type==='match'?'✓':item.type==='missing'?'−':'+'} ${esc(item.expected||item.heard)}<small>${item.type==='match'?'Matched · 일치':item.type==='missing'?'Not heard · 인식 안 됨':'Extra · 추가'}</small></span>`).join('')}</div><p>${result.counts.matches} / ${result.counts.expected} reference words matched.<small lang="ko">기준 단어 ${result.counts.expected}개 중 ${result.counts.matches}개가 일치해요.</small></p><p class="hint">This compares words, not pronunciation or intonation.<small lang="ko">단어를 비교한 결과예요. 발음이나 억양 점수가 아니에요.</small></p>`;
}
function listenInput(kind){
 if(recording){if(recordingOwner?.id===(kind==='spell'?'spell-mic':'phrase-mic'))recording.stop();else toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}
 if(recognition){try{recognition.stop();}catch{recognition.abort();}return;}
 cancelInput();stopSound();
 const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(config.transcription&&kind==='phrase'&&phraseBlob){transcribeBlob(kind,phraseBlob,inputGeneration);return;}
 if(!Engine){if(config.transcription){recordTranscription(kind);return;}const status=kind==='spell'?$('#transcript-note'):$('#repeat-status');status.textContent='Automatic recognition is unavailable here. Type your answer or connect transcription. · 현재 자동 인식을 지원하지 않아요. 직접 입력하거나 전사 서비스를 연결하세요.';return;}
 const button=kind==='spell'?$('#spell-mic'):$('#phrase-mic'),status=kind==='spell'?$('#transcript-note'):$('#repeat-status');
 const original=button.textContent,token=inputGeneration,engine=new Engine();recognition=engine;
 engine.lang='en-US';engine.interimResults=false;engine.maxAlternatives=1;
 engine.onstart=()=>{if(token!==inputGeneration){engine.abort();return;}button.textContent='Listening… Select again to stop · 듣는 중, 다시 누르면 종료';button.disabled=false;status.textContent='Speak now. · 지금 말하세요.';};
 engine.onresult=e=>{if(token!==inputGeneration||!status.isConnected||(kind==='spell'&&answered))return;acceptTranscript(kind,e.results[0][0].transcript);};
 engine.onerror=e=>{if(token!==inputGeneration||!status.isConnected)return;status.textContent=e.error==='not-allowed'?'Microphone access is needed. You can type instead. · 마이크를 허용하거나 직접 입력하세요.':e.error==='no-speech'?'No speech was heard. Try again. · 말소리를 듣지 못했어요. 다시 시도하세요.':'Recognition failed. Try again or compare a typed transcript. · 인식하지 못했어요. 다시 시도하거나 직접 입력해 비교하세요.';};
 engine.onend=()=>{if(recognition===engine)recognition=null;if(!button.isConnected||(recognition&&recognition!==engine))return;button.textContent=original;button.disabled=answered&&kind==='spell';};
 try{engine.start();}catch{if(recognition===engine)recognition=null;button.textContent=original;button.disabled=answered&&kind==='spell';status.textContent='Recognition could not start. Try again or type. · 인식을 시작하지 못했어요. 다시 시도하거나 직접 입력하세요.';}
}
function acceptTranscript(kind,text){if(kind==='spell'){$('#spelling-answer').value=text;answerMode='speech';$('#transcript-note').textContent=`Heard: ${text}. Confirm the letters, then select Check. · 인식한 글자를 확인한 뒤 채점하세요.`;$('#spelling-answer').focus();}else{showHeardComparison(text);$('#repeat-status').textContent='Compare the words below. · 아래 인식 결과를 비교하세요.';}}
async function transcribeBlob(kind,blob,token){
 const status=kind==='spell'?$('#transcript-note'):$('#repeat-status');
 if(token!==inputGeneration||!status?.isConnected)return;
 status.textContent='Transcribing… · 녹음을 문자로 바꿔요.';
 try{await transcriptGate.run(async signal=>{const res=await fetch('/api/transcribe',{method:'POST',headers:{'Content-Type':blob.type||'audio/webm','x-transcription-task':kind==='spell'?'spelling':'sentence'},body:blob,signal});if(!res.ok)throw Error('transcription');return res.json();},result=>{if(token===inputGeneration&&status.isConnected)acceptTranscript(kind,result.text);});}
 catch{if(token===inputGeneration&&status.isConnected)status.textContent='Transcription failed. Try again or type a transcript. · 전사에 실패했어요. 다시 시도하거나 직접 입력해 비교하세요.';}
}
async function recordTranscription(kind){await beginRecording((blob,token)=>transcribeBlob(kind,blob,token),kind==='spell'?$('#spell-mic'):$('#phrase-mic'));}
let recordingOwner=null,recordingPending=false,recordingURL,phraseBlob=null,phraseRecordingKey='';
async function beginRecording(onDone,button,maxMs=30000){
 if(recording){if(recordingOwner===button&&recording.state!=='inactive')recording.stop();else toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}
 if(recordingPending)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast('Recording is unavailable in this browser. · 이 브라우저는 녹음을 지원하지 않아요.');return;}
 recordingPending=true;stopSound();cancelInput();const token=inputGeneration;
 let stream;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!button.isConnected||token!==inputGeneration){stream.getTracks().forEach(t=>t.stop());return;}const chunks=[],recorder=new MediaRecorder(stream);recording=recorder;recordingOwner=button;const old=button.textContent;button.textContent='■ Stop recording · 녹음 끝내기';
 const timer=setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();},maxMs);
 recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=()=>{clearTimeout(timer);stream.getTracks().forEach(t=>t.stop());if(recording===recorder){recording=null;recordingOwner=null;}button.textContent=old;if(button.isConnected&&token===inputGeneration)onDone(new Blob(chunks,{type:recorder.mimeType}),token);};recorder.start();}
 catch{stream?.getTracks().forEach(t=>t.stop());toast('Allow microphone access, or type instead. · 마이크를 허용하거나 직접 입력하세요.');}
 finally{recordingPending=false;}
}
function recordPhrase(){const key=`${STORE}:${phraseWord}:${phraseIndex}`;beginRecording(blob=>{if(recordingURL)URL.revokeObjectURL(recordingURL);phraseBlob=blob;phraseRecordingKey=key;recordingURL=URL.createObjectURL(blob);$('#record-result').innerHTML='<p>My recording · 내 녹음</p><audio controls></audio>';$('#record-result audio').src=recordingURL;$('#repeat-status').textContent=config.transcription?'Recording ready. Select Check heard words to transcribe it. · 녹음했어요. 인식한 문장 확인을 누르세요.':'Replay your recording. Use live recognition if supported, or type a transcript below. · 내 녹음을 다시 들어보세요. 지원하는 경우 실시간 인식을 사용하거나 아래에 직접 입력하세요.';},$('#record-phrase'));}
function openAssessment(wordId,example){
 if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}
 const word=unit.words.find(w=>w.id===wordId);if(!word)return;
 cancelInput();stopSound();assessmentGate.cancel();assessmentTarget={word,unit:unit.id,example,reference:example===undefined?word.word:word.examples[example].en};assessmentBlob=null;
 if(assessmentURL){URL.revokeObjectURL(assessmentURL);assessmentURL=null;}
 $('#assessment-reference').innerHTML=example===undefined?`<h3>${learningWord(word,unit)}</h3><p class="ipa">${learningIpa(word,unit)} ${learningStress(word,unit)}</p>`:`<h3>${esc(assessmentTarget.reference)}</h3><p lang="ko">${esc(word.examples[example].ko)}</p>`;
 $('#assessment-recording').innerHTML='';$('#assessment-result').innerHTML='';$('#assessment-run').disabled=true;
 $('#assessment-availability').textContent=config.pronunciationAssessment?'Azure Speech is configured. Analysis sends your recording to Azure. · Azure Speech 설정이 있어요. 분석을 누르면 녹음을 Azure로 전송해요.':'Recording and replay work here. Azure Speech must be connected for sound and intonation scores. · 녹음과 다시 듣기는 사용할 수 있어요. 발음·억양 점수에는 Azure Speech 연결이 필요해요.';
 $('#assessment-prosody-note').textContent=example===undefined?'For stress, rhythm, and intonation feedback, practice a full sentence. · 강세·리듬·억양은 문장으로 연습하세요.':'Sentence analysis requests stress, rhythm, and intonation feedback in US English. · 미국식 영어 문장의 강세·리듬·억양을 분석해요.';
 $('#assessment-dialog').showModal();
}
function recordAssessment(){if(!recording){assessmentGate.cancel();assessmentBlob=null;$('#assessment-run').disabled=true;}beginRecording(blob=>{if(!$('#assessment-dialog').open)return;assessmentGate.cancel();assessmentBlob=blob;if(assessmentURL)URL.revokeObjectURL(assessmentURL);assessmentURL=URL.createObjectURL(blob);$('#assessment-recording').innerHTML='<p>My recording · 내 녹음</p><audio controls></audio>';$('#assessment-recording audio').src=assessmentURL;$('#assessment-run').disabled=!config.pronunciationAssessment;$('#assessment-result').textContent='Replay, then select Analyze recording if connected. · 다시 들은 뒤 서비스가 연결되어 있으면 녹음 분석을 누르세요.';},$('#assessment-record'),25000);}
async function analyzeAssessment(){
 if(!assessmentBlob||!assessmentTarget||!config.pronunciationAssessment)return;
 const target=assessmentTarget,blob=assessmentBlob,button=$('#assessment-run');button.disabled=true;
 $('#assessment-result').textContent='Analyzing the recording… · 녹음을 분석해요.';
 try{await assessmentGate.run(async signal=>{const wav=await recordingToWav(blob);if(signal.aborted)throw Error('cancelled');const params=new URLSearchParams({unit:target.unit,word:target.word.id});if(target.example!==undefined)params.set('example',target.example);const res=await fetch(`/api/pronunciation?${params}`,{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav,signal});const data=await res.json();if(!res.ok)throw Error(data.status==='no-match'||data.status==='no-speech'?'NO_SPEECH':data.error?.code||'assessment');return data;},data=>renderAssessment(data));}
 catch(error){if($('#assessment-dialog').open&&target===assessmentTarget)$('#assessment-result').textContent=error.message==='NO_SPEECH'?'No speech was recognized. Record again. · 말소리를 인식하지 못했어요. 다시 녹음하세요.':'Analysis did not complete. Record a short clear clip and try again. · 분석을 완료하지 못했어요. 짧고 또렷하게 다시 녹음하세요.';}
 finally{if($('#assessment-dialog').open&&target===assessmentTarget)button.disabled=!assessmentBlob||!config.pronunciationAssessment;}
}
function renderAssessment(data){
 const labels={accuracy:'Sound accuracy · 발음 정확도',fluency:'Fluency · 유창성',completeness:'Completeness · 문장 완성도',pronunciation:'Overall pronunciation · 전체 발음',prosody:'Stress, rhythm, intonation · 강세·리듬·억양'};
 const errors={None:'No issue detected · 감지된 오류 없음',Mispronunciation:'Check this sound · 발음 확인',Omission:'Missing word · 누락된 단어',Insertion:'Extra word · 추가된 단어',UnexpectedBreak:'Unexpected pause · 예상하지 못한 쉼',MissingBreak:'Pause needed · 쉼 필요',Monotone:'Check intonation · 억양 확인'};
 const errorLabel=type=>type?(errors[type]||`${type} · 서비스 오류 유형`):'';
 const score=value=>Number.isFinite(value)?`${Math.round(value)} / 100`:'Unavailable · 제공 안 됨';
 $('#assessment-result').innerHTML=`<p>Recognized · 인식문: ${esc(data.text||'')}</p><div class="assessment-scores">${Object.entries(labels).filter(([key])=>key!=='prosody'||data.mode==='sentence').map(([key,label])=>`<div><span>${label}</span><strong>${score(data.scores?.[key])}</strong></div>`).join('')}</div>${data.mode==='sentence'&&!data.prosodyAvailable?'<p class="hint">This response has no intonation result. · 이번 응답에는 억양 결과가 없어요.</p>':''}<h3>Word and sound detail · 단어·음소 상세</h3>${(data.words||[]).map(word=>`<article class="assessment-word"><b>${esc(word.word)}</b> ${score(word.accuracy)} <span>${esc(errorLabel(word.errorType))}</span><p>${(word.phonemes||[]).map(sound=>`<span class="phoneme-score">${esc(sound.phoneme)}: ${score(sound.accuracy)}</span>`).join(' ')}</p></article>`).join('')}<p class="hint">These are service estimates. Compare the original audio and your recording.<small lang="ko">서비스가 추정한 점수예요. 원본 음성과 내 녹음을 비교하고 다시 연습하세요.</small></p><p class="hint">Phoneme labels follow the service format and may differ from dictionary IPA.<small lang="ko">음소 표기는 서비스 형식이며 사전의 국제 음성 기호와 다를 수 있어요.</small></p>`;
}
function bindCatalogPage(){
 $('#main').querySelectorAll('[data-unit-card]').forEach(button=>button.onclick=()=>openUnit(Number(button.dataset.unitCard)));
 $('#main').querySelectorAll('[data-catalog-status]').forEach(button=>button.onclick=()=>{catalogStatus=button.dataset.catalogStatus;render();});
 const input=$('#catalog-search');if(input)input.oninput=event=>{const cursor=event.target.selectionStart;catalogQuery=event.target.value;render();$('#catalog-search')?.focus();try{$('#catalog-search')?.setSelectionRange(cursor,cursor);}catch{}};
}
function bindPage(){
 $('#main').querySelectorAll('button[data-ending]').forEach(button=>button.onclick=()=>{
  const word=unit.words[sortPosition%unit.words.length],correct=word.ending===button.dataset.ending,out=$('#ending-result');
  out.className=correct?'feedback success':'feedback retry';
  out.textContent=correct?`✓ ${word.word} ends in -${word.ending}. · 끝 철자는 -${word.ending}예요.`:`Look at the last two letters. Try again. · 마지막 두 글자를 보고 다시 골라 보세요.`;
 });
 $('#next-ending')?.addEventListener('click',()=>{stopSound();sortPosition++;render();});
 $('#main').querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
 $('#main').querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>startSession(b.dataset.start));
 $('#main').querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{if(page==='spell')startSession(b.dataset.scope);else{scope=b.dataset.scope;render();}});
 $('#main').querySelectorAll('[data-listen]').forEach(b=>b.onclick=()=>listenWord(b.dataset.listen));
 $('#main').querySelectorAll('[data-publisher-sentence]').forEach(b=>b.onclick=()=>{const sample=unit.words.find(w=>w.id===b.dataset.publisherSentence)?.publisherSentence;if(sample)speak(sample.en,'en-US',sample.audio,true);});
 $('#main').querySelectorAll('[data-assess-word]').forEach(b=>b.onclick=()=>openAssessment(b.dataset.assessWord));
 $('#main').querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>listenExample(b.dataset.example));
 $('#main').querySelectorAll('[data-dot]').forEach(b=>b.onclick=openDot);
 $('#main').querySelectorAll('[data-practice-word]').forEach(b=>b.onclick=()=>{queue=[unit.words.find(w=>w.id===b.dataset.practiceWord)];position=0;answered=false;navigate('spell');});
 const wordSearch=$('#word-search');if(wordSearch)wordSearch.oninput=e=>{const cursor=e.target.selectionStart;search=e.target.value;render();$('#word-search').focus();try{$('#word-search').setSelectionRange(cursor,cursor);}catch{}};
 $('#spelling-form')?.addEventListener('submit',e=>{e.preventDefault();checkAnswer($('#spelling-answer').value);});
 $('#spelling-answer')?.addEventListener('input',()=>{answerMode='typed';});
 $('#spell-mic')?.addEventListener('click',()=>listenInput('spell'));
 $('#reveal-word')?.addEventListener('click',()=>checkAnswer('',true));
 $('#skip-word')?.addEventListener('click',nextWord);$('#next-word')?.addEventListener('click',nextWord);
 $('#main').querySelectorAll('[data-meaning]').forEach(b=>b.onclick=()=>speak(unit.words.find(w=>w.id===b.dataset.meaning).meaning.ko,'ko-KR'));
 $('#main').querySelectorAll('[data-letter]').forEach(b=>b.onclick=()=>{if(answered)return;$('#spelling-answer').value+=b.dataset.letter;answerMode='typed';speak(b.dataset.letter.toUpperCase());});
 $('#phrase-word')?.addEventListener('change',e=>{if(recording){e.target.value=phraseWord;toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}stopSound();phraseWord=Number(e.target.value);phraseIndex=0;render();});
 $('#main').querySelectorAll('[data-phrase]').forEach(b=>b.onclick=()=>{if(recording)return;stopSound();phraseIndex=Number(b.dataset.phrase);render();});
 $('#next-phrase')?.addEventListener('click',()=>{if(recording)return;stopSound();phraseIndex++;if(phraseIndex===3){phraseIndex=0;phraseWord=(phraseWord+1)%unit.words.length;}render();});
 $('#heard-form')?.addEventListener('submit',event=>{event.preventDefault();const text=$('#heard-text').value.trim();if(text)showHeardComparison(text);});
 $('#sentence-assessment')?.addEventListener('click',()=>openAssessment(unit.words[phraseWord].id,phraseIndex));
 $('#record-phrase')?.addEventListener('click',recordPhrase);$('#phrase-mic')?.addEventListener('click',()=>listenInput('phrase'));
 $('#main').querySelectorAll('.exercise-form').forEach(form=>form.onsubmit=e=>{e.preventDefault();const activity=unit.activities.find(a=>a.id===form.dataset.activity);if(activity.kind==='open-response'){form.querySelector('.exercise-answer').innerHTML=`<b>Model answer · 예시 답안</b><br>${esc(activity.modelAnswer.en)}<br><span lang="ko">${esc(activity.modelAnswer.ko)}</span><br>Compare the meaning. Other wording can be correct.<br><span lang="ko">뜻을 비교하세요. 표현이 달라도 알맞은 답일 수 있어요.</span>`;return;}const submitted=activity.answers.map((_,i)=>form.elements[`answer${i}`].value.trim().toLowerCase());const matches=activity.kind==='multi'?submitted.length===new Set(submitted).size&&activity.answers.every(a=>submitted.includes(a.toLowerCase())):activity.answers.every((a,i)=>a.toLowerCase()===submitted[i]);const out=form.querySelector('.exercise-answer');out.className=`exercise-answer ${matches?'success':'retry'}`;out.textContent=matches?'✓ Correct! · 맞았어요!':`Try again · 다시 풀어보세요. Answer · 정답: ${activity.answers.join(' / ')}`;});
 $('#export-progress')?.addEventListener('click',()=>download(`emily-${unit.id}-progress.json`,JSON.stringify({unit:unit.id,exportedAt:new Date().toISOString(),progress},null,2),'application/json'));
 $('#reset-progress')?.addEventListener('click',()=>$('#reset-dialog').showModal());
}
function nextWord(){stopSound();cancelInput();if(recording)return;position++;answered=false;answerMode='typed';if(position>=queue.length){$('#main').innerHTML=heading('SESSION COMPLETE · 이번 연습 완료','You showed up. You learned.','연습을 마쳤어요. 어려웠던 단어도 다시 만나 봐요.')+`<div class="completion"><span class="tiny-star">✦</span><h2>Nice work, Emily!<small lang="ko">에밀리, 수고했어요!</small></h2><button class="primary" data-page="progress">See my progress · 내 기록 보기 →</button><button class="secondary" data-start="review">Review tricky words · 어려운 단어 복습</button></div>`;bindPage();queue=[];return;}render();}
function buildBrief(assistantName='Dot'){const remaining=page==='spell'?queue.slice(position):unit.words;return buildDotBrief({unit,origin:new URL('./',location.href).href,wordIds:remaining.map(word=>word.id),assistantName});}
function openDot(){$('#dot-brief').value=buildBrief('Dot');$('#muse-brief').value=buildBrief('Muse');$('#dot-dialog').showModal();}
function download(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function voiceKey(){return `${$('#provider').value}:${$('#voice-language').value}`;}
function showVoiceDescription(){const voice=voiceCatalog.find(v=>v.id===$('#voice').value);$('#voice-description').textContent=voice?[voice.name,voice.language,voice.gender,voice.style,voice.description].filter(Boolean).join(' · '):'';}
function populateVoices(){
 const language=$('#voice-language').value,query=$('#voice-search').value;
 const voices=searchVoices(voiceCatalog,query,language);
 const selected=settings.selections?.[voiceKey()]||($('#provider').value==='browser'&&language==='en-US'?settings.voice:'');
 const saved=selected&&!voices.some(v=>v.id===selected)?`<option value="${esc(selected)}" selected>Saved voice · 저장한 음성: ${esc(voiceCatalog.find(v=>v.id===selected)?.name||selected)}</option>`:'';
 $('#voice').innerHTML='<option value="">Automatic voice · 자동 선택</option>'+saved+voices.map(v=>`<option value="${esc(v.id)}" ${selected===v.id?'selected':''}>${esc(v.name)} · ${esc(v.language)}${v.style?' · '+esc(v.style):''}</option>`).join('');
 $('#voice-count').textContent=`${voices.length} matching voices · 검색 결과 ${voices.length}개`;
 showVoiceDescription();
}
async function loadVoices(){
 const request=++voiceRequest,language=$('#voice-language').value;
 const provider=$('#provider').value==='auto'?config.speechProviders[0]:$('#provider').value;
 $('#voice-description').textContent='';
 $('#provider-note').textContent=`Cloud voices configured · 설정한 클라우드: ${(config.speechProviders||[]).join(', ')||'None · 없음'}. Original recordings keep their original voice. · 원본 음원은 원래 음성으로 재생해요.`;
 $('#voice-count').textContent='Loading voices… · 음성을 불러와요';
 $('#voice').disabled=true;voiceCatalog=[];
 try{
  if(provider==='browser'){
   voiceCatalog=(window.speechSynthesis?.getVoices()||[]).filter(v=>Number.isFinite(voiceScore(v,language))).sort((a,b)=>voiceScore(b,language)-voiceScore(a,language)).map(v=>({id:v.voiceURI,name:v.name,language:v.lang,provider:'browser',description:v.localService?'Device · 기기 내 음성':'Online · 온라인 음성'}));
  }else if(provider){
   const response=await fetch(`/api/voices?provider=${encodeURIComponent(provider)}&lang=${encodeURIComponent(language)}&q=${encodeURIComponent($('#voice-search').value.slice(0,80))}`);
   if(!response.ok)throw Error('catalog');
   const result=await response.json();if(request!==voiceRequest)return;
   voiceCatalog=result.voices||[];
   if(!result.configured)$('#provider-note').textContent='This cloud provider is not configured. Choose device voices to listen now. · 이 클라우드 음성은 아직 설정하지 않았어요. 기기 음성을 선택하면 바로 들을 수 있어요.';
  }else $('#provider-note').textContent='No cloud provider is configured. Choose device voices. · 설정한 클라우드 음성이 없어요. 기기 음성을 선택하세요.';
  if(request!==voiceRequest)return;
  populateVoices();
 }catch{if(request!==voiceRequest)return;$('#voice').innerHTML='<option value="">Automatic voice · 자동 선택</option>';$('#voice-count').textContent='Voice search unavailable. Try device voices. · 음성을 검색하지 못했어요. 기기 음성을 선택하세요.';}
 finally{if(request===voiceRequest)$('#voice').disabled=false;}
}
function saveSettings(){settings={...settings,provider:$('#provider').value,rate:Number($('#rate').value),style:$('#voice-style').value,publisherFirst:$('#publisher-first').checked};try{localStorage.setItem('emily-spelling.voice',JSON.stringify(settings));}catch{}$('#rate-label').textContent=`${settings.rate.toFixed(2)}×`;}
function setPreviewText(){const korean=$('#voice-language').value==='ko-KR';$('#voice-preview').value=korean?unit.overview.ko:unit.number===8?'Angel. Angle. Council. Counsel. A new pupil joined our class.':`${unit.words[0].word}. ${unit.words[0].examples[0].en}`;}
function openVoiceSettings(){
 $('#provider').value=settings.provider;$('#voice-language').value='en-US';$('#voice-search').value='';$('#voice-style').value=settings.style;$('#publisher-first').checked=settings.publisherFirst;$('#rate').value=settings.rate;$('#rate-label').textContent=`${Number(settings.rate).toFixed(2)}×`;
 $('#provider-note').textContent=`Cloud voices configured · 설정한 클라우드: ${(config.speechProviders||[]).join(', ')||'None · 없음'}. Textbook audio uses its original voice. · 교과서 음원은 원래 음성으로 재생해요.`;
 $('#voice-preview-status').textContent='Preview a voice before you start. · 수업 전에 음성을 들어 보세요.';
 setPreviewText();$('#settings-dialog').showModal();loadVoices();
}
async function loadUnit(number){
 cancelInput();
 const entry=registry.units.find(u=>u.number===number&&u.available);if(!entry?.file)throw Error('unit');
 const response=await fetch(new URL(`./units/${entry.file}`,import.meta.url));if(!response.ok)throw Error('unit');const loaded=await response.json();
 if(!loaded.words?.length || loaded.draft)throw Error('draft');
 unit=loaded;STORE=`emily-spelling.${unit.id}.v1`;progress={};
 try{progress=cleanProgress(JSON.parse(localStorage.getItem(STORE)||'{}'),unit.words);}catch{storageOK=false;}
 try{localStorage.setItem(LAST_UNIT,String(unit.number));}catch{storageOK=false;}
 queue=[];position=0;answered=false;answerMode='typed';phraseIndex=0;phraseWord=0;search='';scope='all';page='home';sortPosition=0;
 $('.footer-right').textContent=`Unit ${unit.number} · Pages / 쪽 ${unit.sourcePages.join(', ')}`;
}
function routeForUnit(number){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('unit',String(number));return `${url.pathname}${url.search}`;}
function showCatalog({updateHistory=true}={}){
 if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}
 stopSound();recognition?.abort();page='catalog';
 if(updateHistory)history.pushState(null,'',location.pathname);
 render();
}
async function openUnit(number,{updateHistory=true}={}){
 const entry=registry.units.find(item=>item.number===number);
 if(!entry?.available){toast('This chapter is coming later. · 이 단원은 준비 중이에요.');return;}
 if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}
 stopSound();recognition?.abort();
 try{await loadUnit(number);if(updateHistory)history.pushState(null,'',routeForUnit(number));render();}
 catch{toast('This lesson did not load. Try again. · 수업을 불러오지 못했어요. 다시 시도하세요.');}
}
async function loadCatalogDetails(){
 const needsDetails=entry=>entry.available&&entry.file&&(!Number.isInteger(entry.wordCount)||!Array.isArray(entry.sourcePages)||!Array.isArray(entry.wordIds));
 await Promise.all(registry.units.filter(needsDetails).map(async entry=>{
  try{const response=await fetch(new URL(`./units/${entry.file}`,import.meta.url));if(response.ok)catalogDetails.set(entry.number,await response.json());}catch{}
 }));
}
function setUnitOptions(){
 $('#unit').innerHTML='<option value="">All chapters · 전체 단원</option>'+registry.units.map(entry=>{const topic=entry.topic||catalogDetails.get(entry.number)?.topic||{};return `<option value="${entry.number}" ${entry.available?'':'disabled'}>Unit ${String(entry.number).padStart(2,'0')} · ${esc(entry.available?(topic.en||'Spelling')+' · '+(topic.ko||'철자 학습'):'Coming later · 준비 중')}</option>`;}).join('');
}
async function init(){
 try{const indexResponse=await fetch(new URL('./units/index.json',import.meta.url));if(!indexResponse.ok)throw Error('registry');registry=await indexResponse.json();await loadCatalogDetails();
 if(!document.querySelector('meta[name="emily-hosting"][content="static"]'))try{const res=await fetch('/api/config');if(res.ok)config={...config,...await res.json()};}catch{}
 const params=new URLSearchParams(location.search),route=requestedUnit(location.search,registry);if(route?.available)await loadUnit(route.number);else{page='catalog';if(params.has('unit'))history.replaceState(null,'',location.pathname);}
 setUnitOptions();$('#unit').onchange=e=>{const value=e.target.value;if(!value)showCatalog();else openUnit(Number(value));};
 $('#navigation').onclick=e=>{const b=e.target.closest('[data-page]');if(b)navigate(b.dataset.page);};
 $('.brand').onclick=e=>{e.preventDefault();showCatalog();};$('#dot-open').onclick=openDot;
 $('#audio-settings').onclick=openVoiceSettings;
 document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
 $('#confirm-reset').onclick=()=>{progress={};save();$('#reset-dialog').close();render();};
 ['rate','voice-style','publisher-first'].forEach(id=>$('#'+id).onchange=saveSettings);$('#rate').oninput=()=>$('#rate-label').textContent=`${Number($('#rate').value).toFixed(2)}×`;
 $('#provider').onchange=()=>{stopSound();saveSettings();loadVoices();};
 $('#voice-language').onchange=()=>{stopSound();$('#voice-search').value='';setPreviewText();loadVoices();};
 $('#voice').onchange=()=>{settings.selections={...settings.selections,[voiceKey()]:$('#voice').value};if($('#provider').value==='browser'&&$('#voice-language').value==='en-US')settings.voice=$('#voice').value;showVoiceDescription();saveSettings();};
 $('#voice-search').oninput=populateVoices;$('#search-voices').onclick=loadVoices;
 $('#voice-search').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();loadVoices();}};
 $('#test-voice').onclick=()=>{saveSettings();const text=$('#voice-preview').value.trim();if(text)speak(text,$('#voice-language').value);};
 $('#stop-preview').onclick=()=>{stopSound();$('#voice-preview-status').textContent='Stopped · 재생을 멈췄어요';};
 $('#assessment-record').onclick=recordAssessment;$('#assessment-run').onclick=analyzeAssessment;$('#assessment-model').onclick=()=>{if(recording){toast('Stop your recording first. · 녹음을 먼저 끝내세요.');return;}const target=assessmentTarget;if(!target)return;if(target.example===undefined)listenWord(target.word.id);else listenExample(`${target.word.id}:${target.example}`);};
 $('#assessment-dialog').addEventListener('close',()=>{assessmentGate.cancel();cancelInput();stopSound();if(recordingOwner?.id==='assessment-record'&&recording?.state!=='inactive')recording.stop();assessmentBlob=null;assessmentTarget=null;if(assessmentURL){URL.revokeObjectURL(assessmentURL);assessmentURL=null;}});
 $('#settings-dialog').addEventListener('close',()=>{stopSound();voiceRequest++;});
 window.speechSynthesis?.addEventListener('voiceschanged',()=>{if($('#settings-dialog').open&&$('#provider').value==='browser')loadVoices();});
 async function copyBrief(selector,name){try{await navigator.clipboard.writeText($(selector).value);toast(`${name} lesson brief copied. · ${name} 수업 지침을 복사했어요.`);}catch{$(selector).select();toast('Select and copy the text. · 선택한 지침을 복사하세요.');}}
 $('#copy-dot').onclick=()=>copyBrief('#dot-brief','Dot');$('#copy-muse').onclick=()=>copyBrief('#muse-brief','Muse');
 $('#download-dot').onclick=()=>download(`emily-${unit.id}-dot-brief.txt`,buildBrief('Dot'));$('#download-muse').onclick=()=>download(`emily-${unit.id}-muse-brief.txt`,buildBrief('Muse'));
 window.addEventListener('popstate',async()=>{const params=new URLSearchParams(location.search),next=requestedUnit(location.search,registry);if(next?.available)await openUnit(next.number,{updateHistory:false});else{if(params.has('unit'))history.replaceState(null,'',location.pathname);showCatalog({updateHistory:false});}});
 render();if(!storageOK)toast('Saved progress could not be loaded. · 저장한 기록을 불러오지 못했어요.');
 }catch{$('#main').innerHTML=empty('The lesson did not load. Start the local server, then reload.','로컬 서버를 실행한 뒤 페이지를 다시 여세요.');}
}
window.addEventListener('beforeunload',()=>{assessmentGate.cancel();stopSound();recognition?.abort();if(recording?.state==='recording')recording.stop();if(recordingURL)URL.revokeObjectURL(recordingURL);});
init();
