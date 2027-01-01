import { POLICY_V1, POLICY_V2 } from "../baseline/engine.mjs";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { cloudflareRoutes } from "../server/cloud/cloudflare.ts";
import { groqRoutes } from "../server/cloud/groq.ts";
import { fixture } from "./cloud-fixture.ts";
import { plans } from "../server/cloud/db.ts";
import assert from "node:assert/strict";
const f = await fixture();
f.ai.plans = plans({});
const browser = await chromium.launch();
const errors = [];
try {
  const p = await browser.newPage({ viewport: { width: 1250, height: 900 } });
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const label = (name) => p.getByLabel(name, { exact: true });
  const snap = async (name) => {
    if (process.env.CAPTURE)
      await p.screenshot({
        path: process.env.CAPTURE + "/" + name + ".png",
        fullPage: true,
      });
  };
  await p.route("https://api.pwnedpasswords.com/range/*", (route) =>
    route.fulfill({
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
      },
      body: ("A".repeat(35) + ":2\r\n").repeat(800),
    }),
  );
  await p.goto(f.base);
  await p.getByRole("heading", { name: "Sign in" }).waitFor();
  const logo = p.locator(".brand .neural-mark");
  await logo.waitFor();
  const image = await p.request.get(f.base + "/neuralos.png");
  assert.equal(image.headers()["content-type"], "image/png");
  assert.deepEqual(await image.body(), readFileSync("ui/neuralos.png"));
  await snap("sign-in");
  await click("Create an account");
  const credentials = async () => {
    await label("Work email").fill("founder@example.test");
    await label("Password").fill("demo-password-12345");
  };
  await credentials();
  await click("Create account");
  await label("Workspace name").fill("NeuralOS Studio");
  await p.locator("select[name=plan]").selectOption("team");
  await click("Create workspace");
  await p.getByText("Agent actions").waitFor();
  await logo.waitFor();
  await snap("workspace-brand");
  await p.getByText("Settings & billing").click();
  await p.getByText("Billing & usage").waitFor();
  await p.getByText("Managed tokens", { exact: false }).waitFor();
  await p.getByText(/Managed AI preview uses server-side rules/).waitFor();
  assert.equal(await label("Provider").inputValue(), "managed");
  assert.equal(await label("Provider key").count(), 0);
  await logo.waitFor();
  await snap("billing");
  await label("Provider").selectOption("offline");
  await click("Save provider");
  await p.getByText("Active · offline / Rules").waitFor();
  await label("Provider").selectOption("managed");
  await click("Save provider");
  await p.getByText("Active · NeuralOS Managed AI").waitFor();
  await label("Invite by email address").fill("team@example.test");
  await click("Create invitation code");
  await p.getByText("Copy this private code now").waitFor();
  await click("Sign out");
  await credentials();
  await click("Sign in");
  await click("NeuralOS Studio · team");
  await click("Policy sources");
  await click("Import source");
  await label("Source name").fill("Synthetic field kit loans");
  await label("Owner").fill("Synthetic IT");
  await p.locator("textarea").fill(POLICY_V1);
  await click("Import for review");
  await click("Authorize source");
  await p.getByRole("button", { name: "Compile draft" }).waitFor();
  await click("Close");
  const search = async (days) => {
    await click("Company Brain");
    await label("Search company knowledge").fill("manager approval");
    await click("Search");
    await p
      .getByText("Require manager approval above " + days + " days.", {
        exact: true,
      })
      .waitFor();
    await click("[1] Synthetic field kit loans · L5");
    await p
      .locator("pre")
      .filter({ hasText: "approval above " + days + " days." })
      .waitFor();
    await click("Close");
  };
  await search(7);
  await click("Policy sources");
  await click("Synthetic field kit loans");
  await click("Compile draft");
  await click("Approve & publish");
  await click("Run simulation");
  await p.locator(".result").getByText("READY").waitFor();
  await click("Propose correction");
  await label("Correction note").fill("Manager above five days");
  await p.getByLabel("Expected outcome").selectOption("MANAGER_REVIEW");
  await p.locator("textarea").fill(POLICY_V2);
  await click("Authorize & propose draft");
  await p.getByText("Correction v2").waitFor();
  await click("Approve & publish");
  await click("Run simulation");
  await p.locator(".result").getByText("MANAGER_REVIEW").waitFor();
  await click("Approve this run");
  await p.locator(".result").getByText("READY").waitFor();
  await search(5);
  f.ai.managed = {
    provider: "groq-free",
    routes: groqRoutes,
    monthlyCents: 0,
    infer: async () => assert.fail("Settings cannot request inference"),
  };
  await p.getByText("Settings & billing").click();
  await p.getByText(/Groq Free runs GPT-OSS 120B/).waitFor();
  assert.equal(await label("Provider key").count(), 0);
  f.ai.managed = {
    ...f.ai.managed,
    provider: "cloudflare-free",
    routes: cloudflareRoutes,
  };
  await label("Provider").selectOption("managed");
  await click("Save provider");
  await p.getByText(/Cloudflare Workers AI runs GPT-OSS 120B/).waitFor();
  assert.equal(await label("Provider key").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Cloud UI passed signup, team creation, billing, invitation, login, procedure indexing, publication, execution, correction, human gate and Groq and Cloudflare disclosures.",
  );
} catch (e) {
  console.log(
    errors,
    (await browser.contexts()[0].pages()[0].locator("body").innerText()).slice(
      0,
      350,
    ),
  );
  throw e;
} finally {
  await browser.close();
  await f.close();
}
