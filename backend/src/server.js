const {existsSync}=require('node:fs');
if(existsSync('.env'))process.loadEnvFile('.env');
const {createApp}=require('./app');
const port=Number(process.env.PORT||5000);
createApp().listen(port,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+port));
