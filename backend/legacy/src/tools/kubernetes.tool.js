const { exec } = require("child_process");
const util = require("util");
const logger = require("../utils/logger");

const execAsync = util.promisify(exec);

const kubernetesTool = {

    async getPods() {
        try {
            const { stdout } = await execAsync("kubectl get pods");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get pods: ${err.stderr || err.message}`);
        }
    },

    async getNodes() {
        try {
            const { stdout } = await execAsync("kubectl get nodes");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get nodes: ${err.stderr || err.message}`);
        }
    },

    async getServices() {
        try {
            const { stdout } = await execAsync("kubectl get services");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get services: ${err.stderr || err.message}`);
        }
    },

    async getDeployments() {
        try {
            const { stdout } = await execAsync("kubectl get deployments");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get deployments: ${err.stderr || err.message}`);
        }
    },

    async describePod(pod) {
        try {
            const { stdout } = await execAsync(`kubectl describe pod ${pod}`);
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to describe pod: ${err.stderr || err.message}`);
        }
    },

    async getLogs(pod) {
        try {
            const { stdout } = await execAsync(`kubectl logs ${pod}`);
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get logs: ${err.stderr || err.message}`);
        }
    },

    async getNamespaces() {
        try {
            const { stdout } = await execAsync("kubectl get namespaces");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get namespaces: ${err.stderr || err.message}`);
        }
    },

    async getEvents() {
        try {
            const { stdout } = await execAsync("kubectl get events");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get events: ${err.stderr || err.message}`);
        }
    },

    async getConfigMaps() {
        try {
            const { stdout } = await execAsync("kubectl get configmaps");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get ConfigMaps: ${err.stderr || err.message}`);
        }
    },

    async getSecrets() {
        try {
            const { stdout } = await execAsync("kubectl get secrets");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.message);
            throw new Error(`Failed to get secrets: ${err.stderr || err.message}`);
        }
    },
    
    async getAll() {
    try {
        const { stdout } = await execAsync("kubectl get all");
        logger.success("Kubernetes command executed successfully.");
        return stdout.trim();
    } catch (err) {
        logger.error(err.message);
        throw new Error(`Failed to get resources : ${err.stderr || err.message}`);
    }
}
};

module.exports = kubernetesTool;