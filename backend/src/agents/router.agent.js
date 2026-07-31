const llm = require("../services/llm.service");
const logger= require("../utils/logger");

const dockerAgent = require("./docker.agent");
const kubernetesAgent = require("./kubernetes.agent");
const gitAgent = require("./github.agent");
const linuxAgent = require("./linux.agent");
const awsAgent = require("./aws.agent");
const routerPrompt = `
You are an AI Router.

Available agents:

- docker
- kubernetes
- git
- linux
- aws

Read the user's request.

Return ONLY ONE WORD from the above list.

Do not explain anything.
`;

const route = async (message) => {

    const agent = await llm.chat(routerPrompt, message);

    logger.info("Selected Agent : " ,agent);

    switch (agent.trim().toLowerCase()) {

        case "docker":
            return dockerAgent.run(message);

        case "kubernetes":
            return kubernetesAgent.run(message);

        case "git":
            return gitAgent.run(message);

        case "linux":
            return linuxAgent.run(message);

        case "aws":
            return awsAgent.run(message);

        default:
            return {
                agent: "Unknown",
                reply: "I don't know which agent should handle this request."
            };
    }
};

module.exports = {
    route
};