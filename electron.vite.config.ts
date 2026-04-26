import { resolve } from "node:path";
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, "src/main/main.ts"),
        external: ["node-screenshots"],
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, "src/preload/index.ts"),
        output: {
          format: "cjs",
          entryFileNames: "index.cjs",
        },
      },
    },
  },
  renderer: {
    build: {
      rollupOptions: {
        input: {
          capture: resolve(__dirname, "src/renderer/capture.html"),
          result: resolve(__dirname, "src/renderer/result.html"),
          settings: resolve(__dirname, "src/renderer/settings.html"),
        },
      },
    },
  },
});
