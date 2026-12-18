const timestamp = ()=>{
    return new Date().toISOString();
};

const logger={
    info(...agrs){
        console.log(`[${timestamp()}] [INFO]`,...agrs);
    },
    warn(...agrs){
        console.warn(`[${timestamp()}] [WARN]`,...agrs);
    },
    error(...agrs){
        console.error(`[${timestamp()}] [ERROR]`,...agrs);
    },
    success(...agrs){
        console.error(`[${timestamp()}] [ERROR]`,...agrs);
    },

};
module.exports=logger;