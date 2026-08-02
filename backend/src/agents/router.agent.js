const llm = require("../services/groq.service");

const logger = require("../utils/logger");

const routerPrompt = require("../prompts/router.prompt");

const dockerAgent = require("./docker.agent");
const kubernetesAgent = require("./kubernetes.agent");
const gitAgent = require("./github.agent");

const awsAgent = require("./aws.agent");

const route = async (message) => {

    const agent = await llm.chat(routerPrompt, message);

    logger.info("Selected Agent:", agent);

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
                success: false,
                reply: "I don't know which agent should handle this request."
            };
    }
};

module.exports = {
    route,
};