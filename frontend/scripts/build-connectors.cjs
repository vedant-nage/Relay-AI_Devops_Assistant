const { buildSync } = require("esbuild");
const path = require("node:path");
buildSync({
  entryPoints: [
    path.resolve(__dirname, "../../backend/connector/kubernetes.js"),
  ],
  outfile: path.resolve(__dirname, "../dist/connectors/kubernetes.cjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
});
require("node:fs").copyFileSync(
  path.resolve(__dirname, "../../deploy/aws/relay-reader.template.json"),
  path.resolve(__dirname, "../dist/connectors/relay-reader.template.json"),
);
