const { exec } = require("child_process");
const util = require("util");
const logger=require("../utils/logger");
const execAsync = util.promisify(exec);

const gitTool = {

    async git_status() {
        try {
            const { stdout } = await execAsync("git status");
            logger.success("git status executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async git_branch() {
        try {
            const { stdout } = await execAsync("git branch");
            logger.success("git branch executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async git_log(container) {
        try {
            const { stdout } = await execAsync("git log --oneline -10");
            logger.success("git logs executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },


    async git_diff(container) {
        try {
            const { stdout } = await execAsync("git diff");
            logger.success("git diff executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async git_pull() {
        try {
            const { stdout } = await execAsync("git pull");
            logger.success("git pull executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },
    async git_push() {
        try {
            const { stdout } = await execAsync("git push");
            logger.success("git puush executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    }

};

module.exports = gitTool;