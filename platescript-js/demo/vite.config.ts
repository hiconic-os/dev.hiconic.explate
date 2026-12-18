import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = fileURLToPath(new URL("..", import.meta.url));
const packageFile = (name: string, file: string) => path.join(here, "node_modules", name, "dist", file);
export default defineConfig({ root: fileURLToPath(new URL(".", import.meta.url)), base: "./",
  resolve: { alias: {
    "@dev.hiconic/runtime": packageFile("@dev.hiconic/runtime", "tf-js.js"),
    "@dev.hiconic/hc-js-base": packageFile("@dev.hiconic/hc-js-base", "hc-js-base.js"),
    "@dev.hiconic/gm_gm-core-api": packageFile("@dev.hiconic/gm_gm-core-api", "gm-core-api.js")
  } },
  optimizeDeps: { exclude: ["@dev.hiconic/runtime"] },
  build: { outDir: "../demo-dist", emptyOutDir: true } });
