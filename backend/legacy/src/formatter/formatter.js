const llm = require("../services/groq.service");

const formatterPrompt = require("../prompts/formatter.prompt");

const format = async ({ agent, userMessage, toolOutput }) => {
    return await llm.chat(
        formatterPrompt,
                `
        User Request:
        ${userMessage}

        Agent:
        ${agent}

        Raw Command Output:
        ${toolOutput}
        `
            );
};

module.exports = {
    format,
};