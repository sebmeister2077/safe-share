import { cloudflarePagesAdapter } from "@builder.io/qwik-city/adapters/cloudflare-pages/vite";
import { extendConfig } from "@builder.io/qwik-city/vite";
import baseConfig from "../../vite.config";

export default extendConfig(baseConfig, () => {
  return {
    build: {
      ssr: true,
      outDir: "dist/server",
      rollupOptions: {
        input: ["src/entry.cloudflare-pages.tsx", "@qwik-city-plan"],
      },
    },
    // The adapter only auto-detects top-level public files; dot-folders must be listed or SSR answers 404.
    plugins: [cloudflarePagesAdapter({ staticPaths: ["/.well-known/security.txt"] })],
  };
});
