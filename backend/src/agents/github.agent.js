const logger =require("../utils/logger");
const gitTool = require("../tools/github.tool");
const parser = require("../parsers/github.parser");
const formatter=require("../formatter/formatter");
const {execute} = require("../executor/tool.executor");
const run = async (message) => {

    try{
            const { tool, arguments: args } = await parser.parse(message);

            const tools = {

                git_status: gitTool.status,
                git_log: gitTool.log,
                git_branch: gitTool.branch,
                git_diff: gitTool.diff,
                git_remote: gitTool.remote,
                git_show: gitTool.show,
                git_add: gitTool.add,
                git_commit: gitTool.commit,
                git_pull: gitTool.pull,
                git_push: gitTool.push

            };

            // console.log("Selected Tool:", tool);
            logger.info("Selected agent :",tool)
            const result = await execute(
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