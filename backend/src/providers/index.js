const { docker } = require("./docker");
const { kubernetes } = require("./kubernetes");
const { validate } = require("../config/provider-validation");
const providers = { Docker: docker, Kubernetes: kubernetes };
function connect(kind, c, env) {
  validate(kind, c, env);
  return providers[kind]({
    ...c,
    network: require("../security/provider-network").providerNetwork(env),
  });
}
module.exports = { connect };
