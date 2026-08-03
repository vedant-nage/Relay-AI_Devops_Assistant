function errorHandler(agent, error) {

    const stderr = (error.stderr || error.message || "").toLowerCase();

    switch (agent) {

        case "Docker":
            if (stderr.includes("no such container")) {
                return {
                    success: false,
                    type: "CONTAINER_NOT_FOUND",
                    message: "The requested container does not exist.",
                    suggestions: [
                        "Run docker ps -a",
                        "Verify the container name."
                    ]
                };
            }
            break;

        case "Kubernetes":
            if (stderr.includes("no resources found")) {
                return {
                    success: false,
                    type: "NO_RESOURCES",
                    message: "No Kubernetes resources were found.",
                    suggestions: [
                        "Deploy an application.",
                        "Check another namespace."
                    ]
                };
            }
            break;

        case "Git":
            if (stderr.includes("not a git repository")) {
                return {
                    success: false,
                    type: "NOT_A_GIT_REPOSITORY",
                    message: "Current directory is not a Git repository.",
                    suggestions: [
                        "Run git init.",
                        "Open an existing Git repository."
                    ]
                };
            }
            break;

        case "AWS":
            if (stderr.includes("unable to locate credentials")) {
                return {
                    success: false,
                    type: "AWS_CREDENTIALS_NOT_FOUND",
                    message: "AWS credentials are missing.",
                    suggestions: [
                        "Run aws configure."
                    ]
                };
            }
            break;
    }

    return {
        success: false,
        type: "UNKNOWN_ERROR",
        message: error.message,
        suggestions: []
    };
}

module.exports = {
    errorHandler,
};