import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const nativeUrl = process.env.LESSON_NATIVE_URL;
test.skip(!nativeUrl, "Set LESSON_NATIVE_URL to the running local practice server");
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } });

async function openLesson(page: Page, buffer: Buffer) {
  await page.getByLabel("Open lesson").setInputFiles({ name: "input.ygolesson", mimeType: "application/json", buffer });
}
async function choosePeacock(page: Page) {
  await page.getByLabel("Search cards").fill("12375297");
  await page.locator(".studio-cards button").filter({ hasText: "12375297" }).click();
}
async function checkedExport(page: Page, filename: string) {
  const requestPromise = page.waitForRequest(r => r.url().endsWith("/api/practice/validate") && r.method() === "POST");
  const responsePromise = page.waitForResponse(r => r.url().endsWith("/api/practice/validate") && r.request().method() === "POST");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Check & export" }).click();
  const [request, response] = await Promise.all([requestPromise, responsePromise]);
  expect(response.ok(), await response.text()).toBeTruthy();
  const download = await downloadPromise;
  expect(await response.json()).toMatchObject({ valid: true });
  const bytes = await readFile((await download.path())!);
  expect(bytes.equals(request.postDataBuffer()!)).toBe(true);
  if (process.env.LESSON_EXPORT_DIR) {
    await mkdir(process.env.LESSON_EXPORT_DIR, { recursive: true });
    await writeFile(path.join(process.env.LESSON_EXPORT_DIR, filename), bytes);
  }
  const count = await page.locator(".react-flow__node").count();
  await openLesson(page, bytes);
  await expect(page.locator(".react-flow__node")).toHaveCount(count);
  return JSON.parse(bytes.toString());
}
test("extend tutorial with a checked normal summon", async ({ page }) => {
  const lesson = JSON.parse(await readFile("../data/practice/tutorial-lucina-peacock.ygolesson", "utf8"));
  lesson.graph.nodes = lesson.graph.nodes.filter((node: { id: string }) => node.id !== "normal");
  lesson.graph.edges = lesson.graph.edges.filter((edge: { target: string }) => edge.target !== "normal");
  await page.goto(`${nativeUrl}/#lesson-designer`);
  await openLesson(page, Buffer.from(JSON.stringify(lesson)));
  await page.getByRole("button", { name: "Select step select" }).click();
  await page.getByRole("button", { name: "Add branch" }).click();
  await choosePeacock(page);
  await page.getByLabel("Action").selectOption("summon");
  await page.getByLabel("Summon kind").selectOption("normal");
  const exported = await checkedExport(page, "tutorial.ygolesson");
  expect(exported.graph.nodes.at(-1)).toMatchObject({ action: "summon", copy: "peacock", effect: "normal" });
});
test("add a checked uninterrupted branch alongside Ash", async ({ page }) => {
  await page.goto(`${nativeUrl}/#lesson-designer`);
  await openLesson(page, await readFile("../data/practice/lucina-ash.ygolesson"));
  await page.getByRole("button", { name: "Select step search" }).click();
  await page.getByRole("button", { name: "Add branch" }).click();
  await choosePeacock(page);
  await page.getByLabel("Action").selectOption("select");
  await page.getByLabel("unresolved").fill("");
  await page.getByRole("button", { name: "Add branch" }).click();
  await choosePeacock(page);
  await page.getByLabel("Action").selectOption("summon");
  await page.getByLabel("Summon kind").selectOption("normal");
  const exported = await checkedExport(page, "ash.ygolesson");
  expect(exported.graph.variants).toHaveLength(2);
  expect(exported.graph.nodes.find((node: { id: string }) => node.id === "interrupt")).toMatchObject({ copy: "interruption", effect: "hand effect" });
  expect(exported.graph.nodes.some((node: { action: string; copy: string }) => node.action === "select" && node.copy === "peacock")).toBe(true);
});
