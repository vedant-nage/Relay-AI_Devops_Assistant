const http=require('node:http');
const {randomBytes}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const routes=require('./routes/agent.routes');
const {controller}=require('./controllers/agent.controller');
function createApp(env=process.env,execute,request){
  const handle=controller(env,execute,request);
  const secret=randomBytes(32).toString('hex');
  const pages=new Map([['/','index.html'],['/app.js','app.js'],['/app.css','app.css']].map(([url,name])=>
    [url,readFileSync(path.join(__dirname,'../public',name),'utf8')]));
  return http.createServer(async(req,res)=>{
    const json=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const host='127.0.0.1:'+req.socket.localPort;
    if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))return json(403,{error:'Local access only'});
    if(req.method==='GET'&&pages.has(req.url)){
      res.setHeader('Content-Type',({'/':'text/html','/app.js':'text/javascript','/app.css':'text/css'})[req.url]+'; charset=utf-8');
      return res.end(pages.get(req.url).replace('__SESSION__',secret));
    }
    if(req.method==='GET'&&req.url==='/api/agent/health')return json(200,{success:true,status:'OK'});
    if(req.headers['x-session']!==secret)return json(403,{error:'Reload the local dashboard.'});
    const op=routes.get(req.method+' '+req.url);
    if(!op)return json(404,{error:'Unknown route'});
    try{
      let size=0;
      const chunks=[];
      for await(const chunk of req){
        size+=chunk.length;
        if(size>300000)return json(413,{error:'Input too large'});
        chunks.push(chunk);
      }
      const data=await handle(op,JSON.parse(Buffer.concat(chunks).toString()||'{}'));
      json(data.status||200,data);
    }catch(err){json(err instanceof SyntaxError?400:500,{error:'Could not process request.'});}
  });
}
module.exports={createApp};
