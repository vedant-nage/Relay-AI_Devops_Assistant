const kubernetesTool = require("../tools/kubernetes.tool");
const parser = require("../parsers/kubernetes.parser");
const formatter=require("../formatter/formatter");
const {execute} = require("../executor/tool.executor");
const logger = require("../utils/logger");

const tools = {
    kubectl_get_pods: kubernetesTool.getPods,
    kubectl_get_nodes: kubernetesTool.getNodes,
    kubectl_get_services: kubernetesTool.getServices,
    kubectl_get_deployments: kubernetesTool.getDeployments,
    kubectl_describe_pod: kubernetesTool.describePod,
    kubectl_logs: kubernetesTool.getLogs,
    kubectl_get_namespaces: kubernetesTool.getNamespaces,
    kubectl_get_events: kubernetesTool.getEvents,
    kubectl_get_configmaps: kubernetesTool.getConfigMaps,
    kubectl_get_secrets: kubernetesTool.getSecrets,
    kubectl_get_all: kubernetesTool.getAll
};
const run = async (message) => {

    try{
        
        const { tool, arguments: args } = await parser.parse(message);

    //console.log("Selected Tool:", tool);

        const result = await execute(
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
            reply: formatted,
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