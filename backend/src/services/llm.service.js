const ollama = require("../config/ollama");

const chat = async (systemPrompt, userMessage) => {

    
    const response = await ollama.chat({
        model: process.env.OLLAMA_MODEL,
        messages: [
            {
                role: "system",
                content: systemPrompt
            },
            {
                role: "user",
                content: userMessage
            }
        ]
    });

    return response.message.content;
};

module.exports = {
    chat
};