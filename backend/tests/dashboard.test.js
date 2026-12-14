const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {createApp}=require('../src/app');

test('dashboard events with simulated DOM and live local HTTP',async t=>{
  const app=createApp({DEVOPS_LOCAL_READS:'true',AI_PROVIDER:'ollama',OLLAMA_MODEL:'mock'},
    async()=> 'fixture status',async()=>({ok:true,json:async()=>({message:{content:'fixture explanation'}})}));
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(()=>app.close());
  const root='http://127.0.0.1:'+app.address().port;
  const html=await (await fetch(root)).text();
  const js=await (await fetch(root+'/app.js')).text();
  const element=()=>({style:{},children:[],append(e){this.children.push(e);},
    replaceChildren(){this.children=[];},setAttribute(){}});
  const nodes=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],element()]));
  const document={querySelector:()=>({content:html.match(/name="session" content="(.*?)"/)[1]}),
    querySelectorAll:()=>[],getElementById:id=>nodes[id],createElement:element};
  await vm.runInNewContext(js,{document,fetch:(p,opt)=>fetch(root+p,opt)});
  assert.ok(nodes.choices.children.length);
  nodes.message.value='git status';
  nodes.form.onsubmit({preventDefault(){}});
  for(let i=0;i<100 && !nodes.command.textContent;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(nodes.command.textContent,'git status --short');
  await nodes.approve.onclick();
  assert.equal(nodes.output.textContent,'fixture status');
  nodes.diagnose.onclick();
  nodes.sample.onclick();
  await nodes.analyze.onclick();
  assert.ok(nodes.results.children.some(e=>e.textContent==='Memory pressure'));
  await nodes.explain.onclick();
  assert.equal(nodes.answer.textContent,'fixture explanation');
  assert.equal(nodes.error.textContent,'');
});
