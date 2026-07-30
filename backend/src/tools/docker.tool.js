const { exec } = require("child_process");
const util = require("util");

const execAsync = util.promisify(exec);

const dockerTool = {

    async docker_ps() {
        try {
            const { stdout } = await execAsync("docker ps");
            return stdout.trim();
        } catch (err) {
            throw new Error(err.stderr || err.message);
        }
    },


    async docker_images() {
        try {
            const { stdout } = await execAsync("docker images");
            return stdout.trim();
        } catch (err) {
            throw new Error(err.stderr || err.message);
        }
    },


    async docker_logs(container) {
        try {
            const { stdout } = await execAsync(`docker logs ${container}`);
            return stdout.trim();
        } catch (err) {
            throw new Error(err.stderr || err.message);
        }
    },


    async docker_inspect(container) {
        try {
            const { stdout } = await execAsync(`docker inspect ${container}`);
            return stdout.trim();
        } catch (err) {
            throw new Error(err.stderr || err.message);
        }
    },


    async docker_compose_up() {
        try {
            const { stdout } = await execAsync("docker compose up -d");
            return stdout.trim();
        } catch (err) {
            throw new Error(err.stderr || err.message);
        }
    }

};

module.exports = dockerTool;