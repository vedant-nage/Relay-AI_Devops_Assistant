// Runs once on a new MongoDB volume using the official image entrypoint.
const password = process.env.MONGO_APP_PASSWORD;
if (!password || !/^[a-fA-F0-9]{64}$/.test(password)) {
  throw new Error("Set MONGO_APP_PASSWORD to 32 random bytes in hex");
}
db.getSiblingDB("relay").createUser({
  user: "relay-app",
  pwd: password,
  roles: [{ role: "readWrite", db: "relay" }],
});
