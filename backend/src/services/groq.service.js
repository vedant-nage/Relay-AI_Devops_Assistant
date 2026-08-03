const Groq = require("groq-sdk");
const { env, constants } = require("../config");

const groq = new Groq({
    apiKey: env.GROQ_API_KEY,
});

async function chat(systemPrompt, userPrompt) {
    const response = await groq.chat.completions.create({
        model: env.GROQ_MODEL,
        messages: [
            {
                role: "system",
                content: systemPrompt,
            },
            {
                role: "user",
                content: userPrompt,
            },
        ],
        temperature: 0,
    });

    return response.choices[0].message.content;
}

module.exports = { chat };