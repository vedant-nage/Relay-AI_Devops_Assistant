const llm = require("../services/groq.service");

const kubernetePrompt=require("../prompts/kubernetes.prompt");

const parse = async (message) => {
    try {
        const response = await llm.chat(kubernetePrompt, message);

        console.log("LLM Response:", response);
        // console.log(kubernetePrompt);
        return JSON.parse(response);
    } catch (err) {
        throw new Error("Failed to parse LLM response.");
    }
};

module.exports={
    parse,
};