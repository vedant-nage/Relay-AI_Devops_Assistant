const test=require('node:test');
const assert=require('node:assert/strict');
const {controller}=require('../src/controllers/agent.controller');
const {plan}=require('../src/agents/router.agent');
const {diagnose}=require('../src/services/diagnostics');
const {createApp}=require('../src/app');
const {createAI}=require('../src/services/explain');

for(const [message,agent] of [['Docker PS','Docker'],['show git status','Git'],['list pods','Kubernetes']]){
  test('local preview '+agent,async()=>{
    const handle=controller({},assert.fail,assert.fail);
    const {response}=await handle('chat',{message});
    assert.equal(response.agent,agent);
    assert.equal(response.approval,null);
    assert.equal((await handle('info')).stats.calls,0);
  });
}
test('optional AWS and no Linux or freeform execution',()=>{
  assert.equal(plan('list s3 buckets'),undefined);
  assert.equal(plan('list s3 buckets',true).agent,'AWS');
  for(const text of ['linux','git status --short extra','docker restart app','delete pods'])assert.equal(plan(text,true),undefined);
});
test('input limits',async()=>{
  const handle=controller({});
  for(const message of [null,' ','x'.repeat(2001)])assert.equal((await handle('chat',{message})).status,400);
  assert.equal((await handle('diagnose',{logs:'x'.repeat(64001)})).status,400);
});
test('one approval only, no request-supplied executable',async()=>{
  const ran=[];
  const handle=controller({DEVOPS_LOCAL_READS:'true'},async cmd=>{ran.push(cmd);return 'ok';});
  const {response}=await handle('chat',{message:'git status'});
  assert.equal(ran.length,0);
  const args={id:response.approval,command:'ignored'};
  const results=await Promise.all([handle('approve',args),handle('approve',args)]);
  assert.equal(results[0].output,'ok');
  assert.equal(results[1].status,409);
  assert.deepEqual(ran,['git status --short']);
});
test('diagnosis is bounded, deduplicated and redacted',()=>{
  const r=diagnose('token=example\nOOMKilled\nOOMKilled\nuser@site.test\n10.0.0.1\nCrashLoopBackOff');
  assert.equal(r.findings.length,2);
  assert.doesNotMatch(r.evidence,/example|site.test|10\.0/);
  assert.equal(r.evidence.split('OOMKilled').length,2);
  assert.ok(diagnose('error '.repeat(1000)).evidence.length<=2400);
});
for(const provider of ['groq','ollama']){
  test(provider+' approval, cache and limit',async()=>{
    let attempts=0;
    const handle=controller({AI_PROVIDER:provider,GROQ_MODEL:'test',GROQ_API_KEY:'mock',OLLAMA_MODEL:'test',AI_CALL_LIMIT:'1'},assert.fail,async(url,options)=>{
      attempts++;
      const payload=JSON.parse(options.body);
      assert.equal(payload.messages[1].content,'OOMKilled');
      assert.equal(payload.max_completion_tokens??payload.options.num_predict,280);
      assert.equal(url.startsWith('http://127.0.0.1'),provider==='ollama');
      return {ok:true,json:async()=>({choices:[{message:{content:'tip'}}],message:{content:'tip'},usage:{prompt_tokens:7,completion_tokens:3},prompt_eval_count:7,eval_count:3})};
    });
    const preview=()=>handle('diagnose',{logs:'OOMKilled'});
    const a=await preview();
    assert.equal(attempts,0);
    assert.equal((await handle('explain',{id:a.approval})).output,'tip');
    assert.equal((await handle('explain',{id:a.approval})).status,409);
    assert.equal((await handle('explain',{id:(await preview()).approval})).output,'tip');
    assert.equal((await handle('explain',{id:(await handle('diagnose',{logs:'different'})).approval})).status,429);
    const {stats}=await handle('info');
    assert.deepEqual([attempts,stats.hits,stats.inputTokens,stats.outputTokens],[1,1,7,3]);
  });
}
test('failed calls count and can be retried',async()=>{
  const ai=createAI({AI_PROVIDER:'ollama',OLLAMA_MODEL:'test'},async()=>({ok:false}));
  await assert.rejects(ai.explain('x'));
  await assert.rejects(ai.explain('x'));
  assert.equal(ai.stats.calls,2);
});
test('local HTTP session required',async t=>{
  const server=createApp({});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const root='http://127.0.0.1:'+server.address().port;
  const token=(await (await fetch(root)).text()).match(/name="session" content="(.*?)"/)[1];
  assert.equal((await fetch(root+'/api/agent/info')).status,403);
  const headers={'X-Session':token};
  assert.equal((await fetch(root+'/api/agent/info',{headers})).status,200);
  assert.equal((await fetch(root+'/api/agent/info',{headers:{...headers,Origin:'https://example.com'}})).status,403);
});
