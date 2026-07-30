const llm=require("../services/llm.service");
const kubernetePrompt=require("../prompts/kubernetes.prompt");

const parse = async (message) => {
    try {
        const response = await llm.chat(kubernetePrompt, message);

        console.log("LLM Response:", response);

        return JSON.parse(response);
    } catch (err) {
        throw new Error("Failed to parse LLM response.");
    }
};

module.exports={
    parse,
};