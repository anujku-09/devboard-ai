import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { processGeminiProxyRequest } from "./api/gemini.ts";

function localGeminiApiPlugin(mode: string): Plugin {
  return {
    name: "devboard-local-gemini-api",
    configureServer(server) {
      const env = loadEnv(mode, process.cwd(), "");

      // Populate server-only env vars for verifySupabaseJwt without exposing them to client bundle
      if (!process.env.SUPABASE_URL && env.VITE_SUPABASE_URL) {
        process.env.SUPABASE_URL = env.VITE_SUPABASE_URL;
      }
      if (!process.env.SUPABASE_ANON_KEY && env.VITE_SUPABASE_ANON_KEY) {
        process.env.SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY;
      }

      server.middlewares.use("/api/gemini", (req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", async () => {
          try {
            const bodyText = Buffer.concat(chunks).toString("utf8");
            const result = await processGeminiProxyRequest({
              method: req.method || "GET",
              authHeader: typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
              clientIp: req.socket?.remoteAddress || "127.0.0.1",
              bodyText,
              apiKey: env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY,
              envModel: env.GEMINI_MODEL || env.VITE_GEMINI_MODEL,
            });

            res.statusCode = result.status;
            res.setHeader("Content-Type", "application/json");
            if (result.headers) {
              for (const [k, v] of Object.entries(result.headers)) {
                res.setHeader(k, v);
              }
            }
            res.end(JSON.stringify(result.body));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : "Local dev Gemini proxy error",
              })
            );
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    localGeminiApiPlugin(mode),
  ],
}));
