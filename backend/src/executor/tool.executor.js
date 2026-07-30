const execute = async (tools, tool, args = []) => {
    if (!tools[tool]) {
        throw new Error(`Unknown tool: ${tool}`);
    }

    return await tools[tool](...args);
};

module.exports = {
    executor:{
        execute,
    }
};