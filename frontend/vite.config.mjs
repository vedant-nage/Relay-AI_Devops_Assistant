import { defineConfig } from "vite";

const frontendOrigin = "http://127.0.0.1:5173";
const backendOrigin = "http://127.0.0.1:5000";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: backendOrigin,
        changeOrigin: true,
        configure(proxy) {
          // Preserve the backend's origin checks for all other origins.
          proxy.on("proxyReq", (outgoing, incoming) => {
            if (incoming.headers.origin === frontendOrigin) {
              outgoing.setHeader("origin", backendOrigin);
            }
          });
        },
      },
    },
  },
});
