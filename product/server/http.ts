import { Brain } from "./brain.ts";
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Workspace } from "./store.ts";
import { provider } from "./compiler.ts";
import { ids, jsonSchema, check } from "./core.ts";

export function api(workspace: Workspace, human: string, agent: string) {
  check(human && agent && human !== agent, "Separate credentials required.");
  const brain = new Brain(workspace);
  const files = new Map([
    ["/pdf.worker.min.mjs", "text/javascript"],
    ["/", "text/html"],
    ["/app.js", "text/javascript"],
    ["/app.css", "text/css"],
    ["/neuralos.png", "image/png"],
  ]);
  const server = createServer(async (req, res) => {
    const path = req.url || "";
    const address = server.address();
    function send(status: number, body: unknown) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (
      !address ||
      typeof address === "string" ||
      req.headers.host !== "127.0.0.1:" + address.port ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host)
    )
      return send(403, { error: "Local access only." });
    try {
      if (req.method === "GET" && files.has(path)) {
        const content = readFileSync(
          new URL(
            "../dist" + (path === "/" ? "/index.html" : path),
            import.meta.url,
          ),
        );
        res.writeHead(200, {
          "Content-Type":
            path === "/neuralos.png"
              ? "image/png"
              : files.get(path) + "; charset=utf-8",
        });
        res.end(content);
        return;
      }
      const isHuman = req.headers.authorization === "Bearer " + human;
      const isAgent = req.headers.authorization === "Bearer " + agent;
      if (!isHuman && !isAgent)
        return send(401, {
          error: "Open the operator link printed by the server.",
        });
      if (req.method === "GET") {
        if (isHuman && path === "/api/brain")
          return send(200, await brain.board());
        if (isAgent && path.startsWith("/v1/tasks/"))
          return send(200, brain.job(path.slice("/v1/tasks/".length), true));
        if (isHuman && path === "/api/state")
          return send(200, {
            ...workspace.read(),
            mode: workspace.generate ? "LLM" : "Offline",
          });
        if (path === "/v1/schema") return send(200, jsonSchema);
        if (isAgent && path.startsWith("/v1/simulations/"))
          return send(
            200,
            workspace.outcome(path.slice("/v1/simulations/".length)),
          );
        if (isAgent && path.startsWith("/v1/skills/"))
          return send(
            200,
            workspace.retrieve(z.enum(ids).parse(path.slice(11))),
          );
      }
      if (
        req.method === "POST" &&
        ((isHuman && path === "/api/brain") ||
          (isAgent && path === "/v1/brain") ||
          (isHuman && path === "/api/commands") ||
          (isAgent && path === "/v1/simulations"))
      ) {
        if (req.headers["content-type"] !== "application/json")
          return send(415, { error: "JSON required." });
        let bytes = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > (isHuman && path === "/api/brain" ? 1300000 : 40000))
            return send(413, { error: "Body too large." });
          chunks.push(chunk);
        }
        const data = JSON.parse(Buffer.concat(chunks).toString());
        if (path === "/api/brain" || path === "/v1/brain")
          return send(200, { result: await brain.dispatch(data, isAgent) });
        return send(
          200,
          isAgent
            ? workspace.execute(data)
            : { ref: await workspace.dispatch(data) },
        );
      }
      send(403, { error: "Operation unavailable for this role." });
    } catch (e) {
      const message =
        e instanceof z.ZodError
          ? "Invalid or incomplete data. Check the format, fields and workflow."
          : e instanceof SyntaxError
            ? "Invalid JSON."
            : e instanceof Error && !("code" in e)
              ? e.message
              : "Request failed.";
      send(422, { error: message });
    }
  });
  return server;
}
if (import.meta.main) {
  mkdirSync("data", { recursive: true });
  const w = new Workspace("data/workspace.sqlite", provider(process.env));
  const engine = new Brain(w);
  try {
    engine.bootstrap();
  } catch {
    console.warn("Repository unavailable. Sync manually from Company Brain.");
  }
  const human = randomBytes(32).toString("hex"),
    agent = process.env.NEURALOS_AGENT_TOKEN || randomBytes(32).toString("hex");
  const port = Number(process.env.PORT || 4270);
  api(w, human, agent).listen(port, "127.0.0.1", () => {
    engine.start();
    writeFileSync(
      "data/Open-NeuralOS.html",
      '<!doctype html><meta name="referrer" content="no-referrer"><title>NeuralOS</title><a href="http://127.0.0.1:' +
        port +
        "/#" +
        human +
        '">Open private dashboard</a><script>location.replace(document.links[0].href)</script>',
    );
    console.log(
      "Open your private reviewer link in the browser:\nhttp://127.0.0.1:" +
        port +
        "/#" +
        human,
    );
    if (!process.env.NEURALOS_AGENT_TOKEN)
      console.log("Local agent bearer token (simulation only):", agent);
  });
}
