const llm = require("../services/groq.service");

const githubPrompt=require("../prompts/github.prompt");

const parse = async (message) => {
    try {
        const response = await llm.chat(githubPrompt, message);

        console.log("LLM Response:", response);

        return JSON.parse(response);
    } catch (err) {
        throw new Error("Failed to parse LLM response.");
    }
};

module.exports={
    parse,
};