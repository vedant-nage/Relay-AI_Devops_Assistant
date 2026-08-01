const awsTool = require("../tools/aws.tool");
const parser = require("../parsers/aws.parser");
const executor = require("../executor/tool.executor");
const formatter = require("../formatter/formatter");
const logger = require("../utils/logger");

const tools = {

    aws_ec2_instances: awsTool.aws_ec2_instances,
    aws_s3_buckets: awsTool.aws_s3_buckets,
    aws_iam_users: awsTool.aws_iam_users,
    aws_iam_roles: awsTool.aws_iam_roles,
    aws_ecr_repositories: awsTool.aws_ecr_repositories,
    aws_eks_clusters: awsTool.aws_eks_clusters,

};

const run = async (message) => {

    try {

        const { tool, arguments: args } =
            await parser.parse(message);

        logger.info("Selected Tool:", tool);

        const result =
            await executor.execute(
                tools,
                tool,
                args
            );

        const formatted =
            await formatter.format({
                agent: "AWS",
                userMessage: message,
                toolOutput: result,
            });

        return {
            agent: "AWS",
            success: true,
            reply: formatted,
        };

    } catch (err) {

        logger.error(err.message);

        return {
            agent: "AWS",
            success: false,
            reply: err.message,
        };

    }

};

module.exports = {
    run,
};