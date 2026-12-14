const {randomUUID}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {checks,plan}=require('../agents/router.agent');
const {diagnose,redact}=require('../services/diagnostics');
const {createAI}=require('../services/explain');

async function run(command,env){
  const [file,...args]=command.split(' ');
  const childEnv={...env,GIT_OPTIONAL_LOCKS:'0',AWS_PAGER:''};
  delete childEnv.GROQ_API_KEY;
  const {stdout}=await promisify(execFile)(file,args,{
    cwd:env.DEVOPS_WORKDIR||process.cwd(),env:childEnv,timeout:12000,
    maxBuffer:256*1024,windowsHide:true,shell:false
  });
  return stdout;
}
function controller(env,execute=run,request){
  const ai=createAI(env,request);
  const aws=env.DEVOPS_AWS==='true', enabled=env.DEVOPS_LOCAL_READS==='true';
  const pending=new Map(), history=[];
  function record(action){
    history.unshift({at:new Date().toISOString(),action});
    history.length=Math.min(history.length,25);
  }
  function ticket(kind,value){
    if(pending.size>=64)pending.delete(pending.keys().next().value);
    const id=randomUUID();
    pending.set(id,{kind,value,expires:Date.now()+90000});
    return id;
  }
  function take(id,kind){
    const entry=pending.get(id);
    pending.delete(id);
    return entry?.kind===kind && Date.now()<entry.expires?entry.value:null;
  }
  const fail=(error,status=400)=>({status,error,success:false});
  return async (op,body={})=>{
    if(op==='info')return {checks:checks(aws),enabled,stats:ai.stats,history};
    if(op==='chat'){
      const message=body?.message;
      if(typeof message!=='string'||!message.trim()||message.length>2000)return fail('Enter 1–2000 characters.');
      const item=plan(message,aws);
      if(!item)return fail('Choose a supported check or paste logs under Diagnose.');
      record('Preview · '+item.command);
      return {success:true,response:{agent:item.agent,reply:item.command,preview:true,
        approval:enabled?ticket('run',item.command):null}};
    }
    if(op==='approve'){
      const command=take(body?.id,'run');
      if(!enabled||!command)return fail('Preview again. Approval unavailable or expired.',409);
      try{
        const result=await execute(command,env);
        record('Completed · '+command);
        const output=redact(result);
        return {output:output.slice(0,12000)+(output.length>12000?'\n[truncated]':'')||'Command completed with no output.'};
      }catch(err){
        record('Failed · '+command);
        return fail(err.code==='ENOENT'?'Check the CLI installation and working directory.':'Check failed or timed out. Verify your local context.',502);
      }
    }
    if(op==='diagnose'){
      const logs=body?.logs;
      if(typeof logs!=='string'||!logs.trim()||logs.length>64000)return fail('Paste 1–64,000 characters.');
      const report=diagnose(logs);
      record('Local diagnosis · '+report.findings.length+' matches');
      if(ai.stats.provider!=='off' && report.evidence)report.approval=ticket('ai',report.evidence);
      return report;
    }
    if(op==='explain'){
      const evidence=take(body?.id,'ai');
      if(!evidence)return fail('Run local diagnosis again to renew the preview.',409);
      try{
        const output=await ai.explain(evidence);
        record('Explanation · '+ai.stats.provider);
        return {output};
      }catch(err){
        if(err.message==='AI call budget reached')return fail(err.message,429);
        return fail('AI unavailable. Check the model and provider. Local results are still available.',502);
      }
    }
    return fail('Unknown route',404);
  };
}
module.exports={controller};
