import { chromium } from "playwright";
import { Workspace } from "../server/store.ts";
import { api } from "../server/http.ts";
import { Brain } from "../server/brain.ts";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
const w = new Workspace(":memory:");
const b = new Brain(w);
b.bootstrap();
const stop = b.start();
const server = api(w, "human", "agent");
await new Promise((res) => server.listen(0, "127.0.0.1", res));
let browser;
try {
  browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1360, height: 880 } });
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.goto("http://127.0.0.1:" + server.address().port + "/#human");
  await p.getByText("Agent actions").waitFor();
  if (process.env.CAPTURE)
    await p.screenshot({ path: process.env.CAPTURE + "/workspace.png" });
  await p
    .getByLabel("Search company knowledge")
    .fill("How do I build and preview the app with Vite?");
  await click("Search");
  await p.getByText("Source matches · 2").waitFor();
  await click("Email draft");
  if (await p.locator("input[type=checkbox]").count())
    await p.locator("input[type=checkbox]").uncheck();
  await click("Create task");
  await click("Approve & run");
  await p.getByText("Download unsent .eml").waitFor({ timeout: 14000 });
  const dl = p.waitForEvent("download");
  await click("Download unsent .eml");
  assert.match((await dl).suggestedFilename(), /eml$/);
  await p.getByLabel("Verification note").fill("Checked scripts");
  await click("Verify & close");
  await p.getByRole("dialog").getByText("Verified", { exact: true }).waitFor();
  await click("Propose note as knowledge");
  await p.getByText("Awaiting approval").waitFor();
  await click("Add document");
  const upload = p.locator("input[type=file]");
  const pdfPage = await browser.newPage();
  await pdfPage.setContent("<p>Policy memo about asset returns.</p>");
  const pdf = await pdfPage.pdf();
  await pdfPage.close();
  await upload.setInputFiles({
    name: "Memo.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await p.waitForFunction(() =>
    document.querySelector("textarea")?.value.includes("Policy memo"),
  );
  await upload.setInputFiles({
    name: "Guide.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from(
      zipSync({
        "word/document.xml": strToU8(
          '<w:document xmlns:w="urn:word"><w:p><w:t>Payroll is handled by Finance.</w:t></w:p></w:document>',
        ),
      }),
    ),
  });

  await p.waitForFunction(() =>
    document.querySelector("textarea")?.value.includes("Payroll"),
  );
  await p.getByLabel("Owner").fill("Finance");
  await click("Submit for approval");
  await p.getByText("Guide.docx", { exact: true }).click();
  await click("Approve source");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await click("Company Brain");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByLabel("Search company knowledge").fill("Payroll");
  await click("Search");
  await p.getByText("Source matches · 1").waitFor();
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Company Brain browser checks passed.");
} finally {
  await browser?.close();
  stop();
  server.close();
  w.db.close();
}
