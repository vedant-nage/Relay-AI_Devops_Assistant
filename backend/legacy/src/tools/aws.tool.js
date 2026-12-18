const { exec } = require("child_process");
const util = require("util");
const logger = require("../utils/logger");

const execAsync = util.promisify(exec);

const awsTool = {

    async aws_ec2_instances() {
        try {
            const { stdout } = await execAsync("aws ec2 describe-instances");
            logger.success("EC2 instances fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async aws_s3_buckets() {
        try {
            const { stdout } = await execAsync("aws s3 ls");
            logger.success("S3 buckets fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async aws_iam_users() {
        try {
            const { stdout } = await execAsync("aws iam list-users");
            logger.success("IAM users fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async aws_iam_roles() {
        try {
            const { stdout } = await execAsync("aws iam list-roles");
            logger.success("IAM roles fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async aws_ecr_repositories() {
        try {
            const { stdout } = await execAsync("aws ecr describe-repositories");
            logger.success("ECR repositories fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    },

    async aws_eks_clusters() {
        try {
            const { stdout } = await execAsync("aws eks list-clusters");
            logger.success("EKS clusters fetched successfully.");
            return stdout.trim();
        } catch (err) {
            logger.error(err.stderr || err.message);
            throw new Error(err.stderr || err.message);
        }
    }

};

module.exports = awsTool;