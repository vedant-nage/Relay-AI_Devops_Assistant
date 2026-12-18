const llm = require("../services/ollama.service"); // or groq.service if you renamed it

const format = async ({ agent, userMessage, toolOutput }) => {
    const systemPrompt = `
You are an expert ${agent} assistant.

Your job is to explain the output of CLI commands.

Rules:
- Explain the command output in simple language.
- If the output is a table, summarize it clearly.
- Do not invent information.
- If the output is empty, simply say that no resources were found.
`;

    const userPrompt = `
User Request:
${userMessage}

Raw Command Output:
${toolOutput}
`;

    return await llm.chat(systemPrompt, userPrompt);
};

module.exports = {
    format,
};