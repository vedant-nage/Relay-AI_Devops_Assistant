if (require("node:fs").existsSync(".env")) process.loadEnvFile(".env");
const { createApp } = require("./app");
if (
  process.env.PUBLIC_ORIGIN &&
  !process.env.PUBLIC_ORIGIN.startsWith("https://")
)
  throw Error("HTTPS required for external access");
const port = Number(process.env.PORT || 5000);
createApp()
  .then((app) => {
    const server = app.listen(port, process.env.BIND || "127.0.0.1", () =>
      console.log(
        "Open " + (process.env.PUBLIC_ORIGIN || "http://127.0.0.1:" + port),
      ),
    );
    let closing = false;
    const close = () => {
      if (closing) return;
      closing = true;
      server.close(async () => {
        try {
          await app.locals.close();
        } catch {
          process.exitCode = 1;
        }
      });
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  })
  .catch(() => {
    console.error("Check database, vault and provider configuration.");
    process.exitCode = 1;
  });
