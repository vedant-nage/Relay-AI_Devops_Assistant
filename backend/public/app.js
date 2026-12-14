const $=id=>document.getElementById(id);
const text=(id,s)=>{$(id).textContent=s;$(id).hidden=false;};
const session=document.querySelector('meta[name=session]').content;
let provider, approval, aiId;
async function api(path,data){
  const response=await fetch('/api/agent/'+path,{
    headers:{'X-Session':session,'Content-Type':'application/json'},
    method:data?'POST':'GET',body:JSON.stringify(data)
  });
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  return result;
}
function add(parent,tag,content){
  const el=document.createElement(tag);
  el.textContent=content;
  $(parent).append(el);
  return el;
}
async function refresh(){
  const {stats:s,history,checks,enabled}=await api('info');
  provider=s.provider;
  text('provider',provider==='off'?'Local rules only':provider==='groq'?'Groq · Cloud':'Ollama · Local');
  text('calls',s.calls+' / '+s.limit+' AI requests · '+s.hits+' cached');
  $('fill').style.width=100*s.calls/(s.limit||1)+'%';
  text('tokens',s.inputTokens+' input · '+s.outputTokens+' output tokens'+(s.unreported?' · usage incomplete':''));
  $('events').replaceChildren();
  if(!history.length)add('events','p','No checks yet.');
  history.slice(0,6).forEach(e=>add('events','div',new Date(e.at).toLocaleTimeString()+' · '+e.action));
  text('mode',enabled?'Review the command before running it in your current local context.':'Preview only. Local command execution is disabled.');
  if(!$('choices').children.length)checks.forEach(c=>{
    const b=add('choices','button',c.aliases[0]);
    b.onclick=()=>{$('message').value=c.aliases[0];$('form').requestSubmit();};
  });
}
function panel(logs){
  $('checkPanel').hidden=logs;
  $('logPanel').hidden=!logs;
  $('checks').setAttribute('aria-pressed',String(!logs));
  $('diagnose').setAttribute('aria-pressed',String(logs));
  text('error','');
}
$('checks').onclick=()=>panel(false);
$('diagnose').onclick=()=>panel(true);
async function task(fn){
  text('error','');
  const controls=[...document.querySelectorAll('article button,input,textarea')];
  controls.forEach(b=>b.disabled=true);
  try{await fn();}catch(e){text('error',e.message);}
  finally{
    controls.forEach(b=>b.disabled=false);
    refresh().catch(e=>text('error',e.message));
  }
}
$('message').oninput=()=>{for(const id of ['command','approve','output'])$(id).hidden=true;};
$('form').onsubmit=e=>{
  e.preventDefault();
  task(async()=>{
    $('message').oninput();
    const {response:r}=await api('chat',{message:$('message').value});
    text('command',r.reply);
    approval=r.approval;
    $('approve').hidden=!approval;
  });
};
$('approve').onclick=()=>task(async()=>{
  $('approve').hidden=true;
  text('output','Running…');
  try{text('output',(await api('approve',{id:approval})).output);}
  catch(e){$('output').hidden=true;throw e;}
});
$('logs').oninput=()=>{$('results').replaceChildren();$('review').hidden=true;$('answer').hidden=true;};
$('sample').onclick=()=>{
  $('logs').oninput();
  $('logs').value='api-7bd   Warning  BackOff   CrashLoopBackOff\nLast State: Terminated\nReason: OOMKilled\nExit Code: 137';
};
$('analyze').onclick=()=>task(async()=>{
  $('logs').oninput();
  const r=await api('diagnose',{logs:$('logs').value});
  if(!r.findings.length)add('results','p','No known pattern matched. Check the earliest error in the log.');
  r.findings.forEach(f=>{add('results','h3',f.title);add('results','p',f.next);});
  add('results','p',r.originalChars+' characters → '+r.evidence.length+' selected · no model call');
  if(r.approval){
    aiId=r.approval;
    $('review').hidden=false;
    text('caption','Review excerpt for '+provider);
    text('excerpt',r.evidence);
    text('explain','Send excerpt to '+provider);
  }
});
$('explain').onclick=()=>task(async()=>{
  $('explain').hidden=true;
  text('answer','Waiting for '+provider+'…');
  try{text('answer',(await api('explain',{id:aiId})).output);}
  catch(e){$('answer').hidden=true;throw e;}
});
refresh().catch(e=>text('error',e.message));
