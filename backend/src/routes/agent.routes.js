const express = require("express");

const router = express.Router();

const {
    chatWithAgent
} = require("../controllers/agent.controller");

/**
 * Main AI Chat Endpoint
 */
router.post("/chat", chatWithAgent);

/**
 * Health Check Endpoint
 */
router.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "OK",
        service: "AI DevOps Copilot",
        version: "v1.0.0",
        timestamp: new Date().toISOString()
    });
});

module.exports = router;