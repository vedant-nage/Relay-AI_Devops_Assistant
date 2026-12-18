const { exec } = require("child_process");
const util = require("util");
const logger=require("../utils/logger");
const execAsync = util.promisify(exec);

const dockerTool = {

    async docker_ps() {
        try {
            const { stdout } = await execAsync("docker ps");
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async docker_start(container) {
        const { stdout } = await execAsync(`docker start ${container}`);
        return stdout.trim();
    },

    async docker_stop(container) {
        try {
            const { stdout } = await execAsync(`docker stop ${container}`);
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to stop container : ${err.stderr || err.message}`);
        }
    },

    async docker_restart(container) {
        try {
            const { stdout } = await execAsync(`docker restart ${container}`);
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to restart container : ${err.stderr || err.message}`);
        }
    },

    async docker_images() {
        try {
            const { stdout } = await execAsync("docker images");
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async docker_logs(container) {
        try {
            const { stdout } = await execAsync(`docker logs ${container}`);
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },


    async docker_inspect(container) {
        try {
            const { stdout } = await execAsync(`docker inspect ${container}`);
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async docker_compose_up() {
        try {
            const { stdout } = await execAsync("docker compose up -d");
            logger.success("Docker command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.success(err.message);
            throw new Error(err.stderr || err.message);
        }
    }

};

module.exports = dockerTool;