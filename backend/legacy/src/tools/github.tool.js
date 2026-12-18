const { exec } = require("child_process");
const util = require("util");
const logger = require("../utils/logger");

const execAsync = util.promisify(exec);

const gitTool = {

    async status() {
        const { stdout } = await execAsync("git status");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async log() {
        const { stdout } = await execAsync("git log --oneline -10");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async branch() {
        const { stdout } = await execAsync("git branch");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async diff() {
        const { stdout } = await execAsync("git diff");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async remote() {
        const { stdout } = await execAsync("git remote -v");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async show(commit) {
        const { stdout } = await execAsync(`git show ${commit}`);
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async add(file) {
        const { stdout } = await execAsync(`git add ${file}`);
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async commit(message) {
        const { stdout } = await execAsync(`git commit -m "${message}"`);
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async pull() {
        const { stdout } = await execAsync("git pull");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    },

    async push() {
        const { stdout } = await execAsync("git push");
        logger.success("Git command executed successfully.");
        return stdout.trim();
    }

};

module.exports = gitTool;