import { groqScope } from "./cloud/groq.ts";
import { readFileSync } from "node:fs";
import { seal } from "./cloud/keys.ts";
import { credentialScope } from "./cloud/managed.ts";

// Input comes from a secret manager via a pipe, never a command-line argument.
if (process.stdin.isTTY)
  throw Error("Pipe the provider secret via standard input.");
const key = Buffer.from(process.env.KEY_ENCRYPTION_KEY ?? "", "base64");
const credential = readFileSync(0, "utf8").trim();
const groq = process.env.MANAGED_MODE === "groq-free";
if (
  key.length !== 32 ||
  !(groq ? /^gsk_[\w-]{20,500}$/ : /^sk-[\w-]{16,500}$/).test(credential)
)
  throw Error("Invalid encryption key or provider credential.");
console.log(seal(key, groq ? groqScope : credentialScope, credential));
