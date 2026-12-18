const { docker } = require("./docker");
const { kubernetes } = require("./kubernetes");
const { aws } = require("./aws");
const { validate } = require("../config/provider-validation");
const providers = { Docker: docker, Kubernetes: kubernetes, AWS: aws };
function connect(kind, c, env) {
  validate(kind, c, env);
  return providers[kind](c);
}
module.exports = { connect };
