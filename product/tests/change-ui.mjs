import { fixture } from "./cloud-fixture.ts";
import { chromium } from "playwright";
import { POLICY_V1, POLICY_V2 } from "../baseline/engine.mjs";
import { strict as assert } from "node:assert";
const f = await fixture();
const browser = await chromium.launch();
const p = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 1.5,
  reducedMotion: "reduce",
});
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(8000);
const button = (name) => p.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
const fill = (name, value) => p.getByLabel(name, { exact: true }).fill(value);
const capture = async (name) => {
  if (!process.env.IMPACT_CAPTURE) return;
  await p.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await p.screenshot({
    path: process.env.IMPACT_CAPTURE + "/" + name + ".png",
    animations: "disabled",
  });
};
const source = async (text) => {
  await click("Policy sources");
  await click("Import source");
  await fill("Source name", "Field equipment loans");
  await fill("Owner", "Field Operations");
  await p.locator("textarea").fill(text);
  await click("Import for review");
  await button("Authorize source").waitFor();
};
try {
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
  await click("Create an account");
  await fill("Work email", "review@aster.example");
  await fill("Password", "synthetic-demo-2030");
  await click("Create account");
  await fill("Workspace name", "Aster Fieldworks");
  await p.locator("select[name=plan]").selectOption("team");
  await click("Create workspace");
  await source(POLICY_V1);
  await click("Authorize source");
  await click("Compile draft");
  await click("Approve & publish");
  await click("Run simulation");
  await p.locator(".result").getByText("READY").waitFor();
  await capture("02-original");
  await source(POLICY_V2);
  await p.getByText(/Affected skill/).waitFor();
  assert.equal(await p.locator(".line-change").count(), 1);
  await capture("03-impact");
  await click("Authorize source");
  await click("Compile draft");
  await p.getByText("Decision changes").waitFor();
  await p.getByText("Previous run 1").waitFor();
  const changed = button("Accept changes & publish");
  await changed.waitFor();
  await capture("04-review");
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await p.setViewportSize({ width: 1440, height: 960 });
  await changed.click();
  await click("Run simulation");
  await p.locator(".result").getByText("MANAGER_REVIEW").waitFor();
  await capture("05-gate");
  await click("Approve this run");
  await p.locator(".result").getByText("READY").waitFor();
  await click("Version history");
  await p.getByText("Active", { exact: true }).waitFor();
  await capture("06-published");
  assert.deepEqual(errors, []);
  console.log(
    "Policy UI passed: source diff, affected skill, regression replay, mobile review, publication and approval.",
  );
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(-450), errors);
  throw e;
} finally {
  await browser.close();
  await f.close();
}
