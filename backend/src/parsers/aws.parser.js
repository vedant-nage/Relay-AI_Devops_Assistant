const llm = require("../services/groq.service");
const awsPrompt = require("../prompts/aws.prompt");

const parse = async (message) => {

    const response = await llm.chat(
        awsPrompt,
        message
    );

    console.log(response);

    return JSON.parse(response);

};

module.exports = {
    parse,
};