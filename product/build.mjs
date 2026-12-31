import { build } from "esbuild";
import { copyFileSync, writeFileSync } from "node:fs";
import { jsonSchema } from "./server/core.ts";
await build({
  entryPoints: ["ui/app.tsx"],
  bundle: true,
  outfile: "dist/app.js",
  minify: true,
  jsx: "automatic",
  external: ["/neuralos.png"],
  define: { "process.env.NODE_ENV": '"production"' },
});
copyFileSync(
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  "dist/pdf.worker.min.mjs",
);
copyFileSync("ui/neuralos.png", "dist/neuralos.png");
copyFileSync("ui/index.html", "dist/index.html");
writeFileSync("skill.schema.json", JSON.stringify(jsonSchema, null, 2) + "\n");
