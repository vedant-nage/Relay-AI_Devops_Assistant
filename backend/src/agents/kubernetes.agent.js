const kubernetesTool = require("../tools/kubernetes.tool");
const parser = require("../parsers/docker.parser");
const formatter=require("../formatter/formatter");
const {executor} = require("../executor/tool.executor");
const logger = require("../utils/logger");

const tools = {
    kubectl_get_pods: kubernetesTool.getPods,
    kubectl_get_nodes: kubernetesTool.getNodes,
    kubectl_describe_pod: kubernetesTool.describePod,
    kubectl_logs: kubernetesTool.getLogs,
    kubectl_get_services: kubernetesTool.getServices,
    kubectl_get_deployments: kubernetesTool.getDeployments,
};
const run = async (message) => {

    try{
        
        const { tool, arguments: args } = await parser.parse(message);

    //console.log("Selected Tool:", tool);

        const result = await executor.execute(
                tools,
                tool,
                args
        );

        const formatted=await formatter.format({
            agent:"Kubernetes",
            userMessage:message,
            toolOutput:result,
        });
        logger.success("Kubernetes command executed successfully");

        return {
            agent: "Kubernetes",
            success: true,
        };      

    }catch(err){
        logger.error(err.message);
        return{
            agent:"Kubernetes",
            success:false,
        };
    }
};
module.exports = {
    run,
};