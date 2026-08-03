const express = require("express");
const cors = require("cors");

const agentRoutes = require("./routes/agent.routes");
const {errorHandler} = require("./middleware/errorHandler");

const app = express();

app.use(cors());

app.use(express.json());

app.use("/api/agent", agentRoutes);

app.use(errorHandler);

module.exports = app;