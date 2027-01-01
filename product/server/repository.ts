import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check } from "./core.ts";

export const repo = "abdalrahimmakkawi/NeuralOS";
export const base = "25cedb9f83be581741753c643b0f73ac1d6ce62c";
const paths = [
  "README.md",
  "package.json",
  "src/main.tsx",
  "src/App.tsx",
  "vite.config.ts",
  "src/index.css",
  "index.html",
  "metadata.json",
  "tsconfig.json",
];
const root = fileURLToPath(new URL("../../", import.meta.url));
export type Snapshot = {
  sha: string;
  files: { title: string; text: string }[];
};
export function checkout(): Snapshot {
  return {
    sha: base,
    files: paths.map((title) => ({
      title,
      text: execFileSync("git", ["show", base + ":" + title], {
        cwd: root,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 600000,
        timeout: 5000,
      }),
    })),
  };
}
// Keep fetched objects separate from the product repository. No working tree or checkout hooks.
export async function upstream(): Promise<Snapshot> {
  const cache = fileURLToPath(new URL("../data/upstream.git", import.meta.url));
  const run = async (args: string[]) =>
    (
      await promisify(execFile)(
        "git",
        [
          "-c",
          "http.version=HTTP/1.1",
          "-c",
          "credential.helper=",
          "-c",
          "core.hooksPath=NUL",
          ...args,
        ],
        {
          windowsHide: true,
          timeout: 45000,
          maxBuffer: 600000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        },
      )
    ).stdout;
  await run(["init", "--bare", cache]);
  const git = (...args: string[]) => run(["--git-dir=" + cache, ...args]);
  await git(
    "fetch",
    "--depth=1",
    "--no-tags",
    "--no-recurse-submodules",
    "https://github.com/" + repo + ".git",
    "refs/heads/master",
  );
  const sha = (await git("rev-parse", "FETCH_HEAD")).trim();
  check(/^[a-f0-9]{40}$/.test(sha), "Invalid GitHub revision.");
  const files = await Promise.all(
    paths.map(async (title) => ({
      title,
      text: await git("show", sha + ":" + title),
    })),
  );
  return { sha, files };
}
