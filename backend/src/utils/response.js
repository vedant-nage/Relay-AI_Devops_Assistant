const success = (data) => ({
    success: true,
    data
});

const failure = (message) => ({
    success: false,
    message
});

module.exports = {
    success,
    failure
};