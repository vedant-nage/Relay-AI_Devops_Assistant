const { exec } = require("child_process");
const util = require("util");

const run = util.promisify(exec);

const k8sTool = {

    async getPods() {
        try {
            const { stdout } = await run("kubectl get pods");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            throw new Error(`Failed to get pod : ${err.stderr || err.message}`);
        }
    },

    async getNodes() {
        try{
            const { stdout } = await run("kubectl get nodes");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            logger.error(err.message);
            throw new Error(`Failed to get nodes : ${err.stderr || err.message}`);
        }
    },

    async describePod(pod) {
        try{
            const { stdout } = await run(`kubectl describe pod ${pod}`);
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            logger.error(err.message);
            throw new Error(`Failed to Descibe pod : ${err.stderr || err.message}`);
        }
    },

    async getLogs(pod) {
        try{
            const { stdout } = await run(`kubectl logs ${pod}`);
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            logger.error(err.message);
            throw new Error(`Failed Show Logs : ${err.stderr || err.message}`);
        }
    },

    async getServices() {
        try{
            const { stdout } = await run("kubectl get services");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            logger.error(err.message);
            throw new Error(`Failed Show Service : ${err.stderr || err.message}`);
        }
    },

    async getDeployments() {
        try{
            const { stdout } = await run("kubectl get deployments");
            logger.success("Kubernetes command executed successfully.");
            return stdout.trim();
        }catch(err){
            logger.error(err.message);
            throw new Error(`Failed to get Deployment : ${err.stderr || err.message}`);
        }
    }

};

module.exports = k8sTool;