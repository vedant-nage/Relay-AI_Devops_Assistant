const llm = require("../services/groq.service");
const logger = require("../utils/logger");

const routerPrompt = require("../prompts/router.prompt");

const { AGENTS } = require("../config/constants");

const dockerAgent = require("./docker.agent");
const kubernetesAgent = require("./kubernetes.agent");
const gitAgent = require("./github.agent");
const awsAgent = require("./aws.agent");


const agents = {
    [AGENTS.DOCKER]: dockerAgent,
    [AGENTS.KUBERNETES]: kubernetesAgent,
    [AGENTS.GIT]: gitAgent,
    [AGENTS.AWS]: awsAgent,
};

const route = async (message) => {
    const agent = (await llm.chat(routerPrompt, message))
        .trim()
        .toUpperCase();

    logger.info("Selected Agent:", agent);

    if (agent === AGENTS.DOCKER) {
        return dockerAgent.run(message);
    }

    if (agent === AGENTS.KUBERNETES) {
        return kubernetesAgent.run(message);
    }

    if (agent === AGENTS.GIT) {
        return gitAgent.run(message);
    }

    if (agent === AGENTS.LINUX) {
        return linuxAgent.run(message);
    }

    if (agent === AGENTS.AWS) {
        return awsAgent.run(message);
    }

    return {
        agent: "Unknown",
        success: false,
        reply: "I don't know which agent should handle this request."
    };
};

module.exports = {
    route,
};