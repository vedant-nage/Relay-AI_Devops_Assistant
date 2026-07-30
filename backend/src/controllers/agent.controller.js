const routerAgent = require("../agents/router.agent");

const chatWithAgent = async (req, res, next) => {
    try {

        const { message } = req.body;

        const response = await routerAgent.route(message);

        res.status(200).json({
            success: true,
            response
        });

    } catch (error) {
        next(error);
    }
};

module.exports = {
    chatWithAgent
};