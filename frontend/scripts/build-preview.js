const fs = require("node:fs");
const js = require("esbuild").buildSync({
  entryPoints: ["scripts/preview.js"],
  bundle: true,
  minify: true,
  write: false,
}).outputFiles[0].text;
const html = fs.readFileSync("dist/index.html", "utf8");
const read = (p) => fs.readFileSync("dist" + p, "utf8");
const css = read(html.match(/href="([^"]+.css)"/)[1]).replace(
  /url\((\/assets\/[^)]+)\)/g,
  (_, p) =>
    "url(data:font/woff2;base64," +
    fs.readFileSync("dist" + p).toString("base64") +
    ")",
);
const app = read(html.match(/src="([^"]+.js)"/)[1]);
fs.writeFileSync(
  "Relay-preview.html",
  html
    .replace(/<script[^>]+><\/script>/, "")
    .replace(/<link[^>]+>/, () => "<style>" + css + "</style>")
    .replace(
      "</body>",
      () =>
        "<script>" +
        js +
        "</script><script>" +
        app.replace(/<\/script/gi, "<\\/script") +
        "</script></body>",
    ),
);
