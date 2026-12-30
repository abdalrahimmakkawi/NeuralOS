import { readFileSync } from "node:fs";
import { seal } from "./cloud/keys.ts";
import { credentialScope } from "./cloud/managed.ts";

// Input comes from a secret manager via a pipe, never a command-line argument.
if (process.stdin.isTTY)
  throw Error("Pipe the provider secret via standard input.");
const key = Buffer.from(process.env.KEY_ENCRYPTION_KEY ?? "", "base64");
const credential = readFileSync(0, "utf8").trim();
if (key.length !== 32 || !/^sk-[\w-]{16,500}$/.test(credential))
  throw Error("Invalid encryption key or provider credential.");
console.log(seal(key, credentialScope, credential));
