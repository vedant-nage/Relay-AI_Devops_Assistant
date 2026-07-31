const logger =require("../utils/logger");
const gitTool = require("../tools/github.tool");
const parser = require("../parsers/github.praser");
const formatter=require("../formatter/formatter");
const {executor} = require("../executor/tool.executor");
const run = async (message) => {

    try{
            const { tool, arguments: args } = await parser.parse(message);

            const tools = {
                git_status: gitTool.git_status,
                git_branch: gitTool.git_branch,
                git_log: gitTool.git_log,
                git_diff: gitTool.git_diff,
                git_pull: gitTool.git_pull,
            };

            // console.log("Selected Tool:", tool);
            logger.info("Selected agent :",tool)
            const result = await executor.execute(
                tools,
                tool,
                args
            );

            const formatted=await formatter.format({
                agent:"GiHub",
                userMessage:message,
                toolOutput:result,
            });
            
            return {
                agent: "GiHub",
                success: true,
                reply: formatted,
            };
    }catch(err){
        logger.error(err.message);
        throw new Error(err.stderr || err.message);
    }
};
module.exports = {
    run,
};