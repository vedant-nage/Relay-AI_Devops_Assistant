const logger =require("../utils/logger");
const dockerTool = require("../tools/docker.tool");
const parser = require("../parsers/docker.parser");
const formatter=require("../formatter/formatter");
const {execute} = require("../executor/tool.executor");
const run = async (message) => {

    const { tool, arguments: args } = await parser.parse(message);

    const tools = {
        docker_ps: dockerTool.docker_ps,
        docker_images: dockerTool.docker_images,
        docker_logs: dockerTool.docker_logs,
        docker_inspect: dockerTool.docker_inspect,
        docker_compose_up: dockerTool.docker_compose_up,
    };

    // console.log("Selected Tool:", tool);
    const result = await executor.execute(
        tools,
        tool,
        args
    );

    const formatted=await formatter.format({
        agent:"Docker",
        userMessage:message,
        toolOutput:result,
    });
    
    return {
        agent: "Docker",
        success: true,
        reply: formatted,
    };
};
module.exports = {
    run,
};