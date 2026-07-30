const llm = require("../services/llm.service");
const formatterPrompt = require("../prompts/formatter.prompt");

const format = async ({ agent, userMessage, toolOutput }) => {
    return await llm.chat(
        formatterPrompt,
        `
        User Request:
        ${userMessage}

        Agent:
        ${agent}

        Tool Output:
        ${toolOutput}
        `
            );
};

module.exports = {
    format,
};