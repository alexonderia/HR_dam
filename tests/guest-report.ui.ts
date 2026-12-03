import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { guestReport } from "../apps/guest-api/src/service.js";
import { newTask } from "@hr/processing";
import { evaluateResultSchema } from "@hr/contracts";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "@cantoo/pdf-lib";

const fixtures = JSON.parse(await readFile(new URL("./fixtures/evidence-ratings.json", import.meta.url), "utf8"));
const fixture = fixtures.find((f: { name: string }) => f.name === "unknown_is_not_absent");
const { id: _id, ...rating } = fixture.result.clusters[0].profiles[0];
const task = newTask("guest", "synthetic-owner", "Synthetic browser report", []);
const fileId = randomUUID();
task.status = "completed";
task.source_ids = [fileId];
task.jobs.push({ job_id: randomUUID(), task_id: task.id, file_id: fileId, operation: "evaluate", mode: "guest", attempt: 1,
  created_at: task.created_at, deadline: task.deadline, applied: true,
  result: evaluateResultSchema.parse({ status: "completed", candidate: { last_name: "Тестовый", first_name: "Кандидат", middle_name: null, phone: null },
    evaluations: [{ target_id: randomUUID(), ...rating, explanation: "Untrusted evaluator explanation",
      criteria: ["education", "experience", "keywords"].map(name => ({ name, status: "unknown", explanation: "Python: unknown; SQL: met" })) }] }),
});
const report = guestReport(task);
const legacyExplanation = "Опыт работы и навыки указаны в резюме.\nСведения об образовании не указаны.";
report.results.push({ file_id: randomUUID(), ...evaluateResultSchema.parse({ status: "completed",
  candidate: { last_name: "Второй", first_name: "Кандидат", middle_name: null, phone: null },
  evaluations: [{ target_id: randomUUID(), score: 82, explanation: legacyExplanation, matched_keywords: ["SQL"], triggered_stop_factors: [],
    criteria: ["education", "experience", "keywords"].map(name => ({ name, status: "unknown", explanation: "Не указано" })) }] }) });
report.candidate_count = 2;
report.completed_count = 2;
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(id => { if (!localStorage.getItem("hr_guest_task")) localStorage.setItem("hr_guest_task", id); }, task.id);
  const page = await context.newPage(), errors: string[] = [], appRequests: string[] = [];
  let allowDownload = true, downloads = 0;
  page.on("download", () => downloads++);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/report") && !allowDownload) {
      await route.fulfill({ status: 410, contentType: "application/json", body: JSON.stringify({ error: "Срок доступа к данным завершён." }) }); return;
    }
    if (path.startsWith("/api/app/")) appRequests.push(path);
    const body = path === "/api/session" ? { mode: "guest" } : report;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto(process.env.TEST_BASE_URL || "http://localhost:3000");
  const list = page.locator(".report-candidate-button"), detail = page.locator(".report-detail");
  await expect(list).toHaveCount(2);
  await expect(list.locator(".report-score-ring-label strong")).toHaveText(["82", "50"]);
  await expect(page.locator(".guest-processing-badge")).toHaveText("Готово");
  await expect(page.locator(".guest-processing-counts dd")).toHaveText(["1", "2", "2 из 2"]);
  await expect(detail.locator(".rating-rationale .explanation-text")).toHaveText(legacyExplanation);
  await list.nth(1).focus(); await page.keyboard.press("Enter");
  await expect(detail.locator(".report-profile h2")).toHaveText("Тестовый Кандидат");
  const sql = detail.locator(".report-table tbody tr").filter({ hasText: "SQL" });
  const python = detail.locator(".report-table tbody tr").filter({ hasText: "Python" });
  await expect(python.locator(".report-status")).toHaveText("Нужно уточнить");
  await expect(sql.locator(".report-status")).toHaveText("Подтверждено");
  await sql.locator("summary").click();
  await expect(sql.locator("blockquote")).toHaveText("SQL");
  assert.doesNotMatch(await page.locator(".report-dashboard").innerText(), /unknown|SQL: met|Untrusted evaluator explanation/);
  await mkdir(".qa/guest-report", { recursive: true });
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), "resume-report.html");
  await download.saveAs(".qa/guest-report/report.html");
  const downloadedHtml = await readFile(".qa/guest-report/report.html", "utf8");
  assert.match(downloadedHtml, /Обоснование оценки/);
  assert.doesNotMatch(downloadedHtml, /<script|<button|Untrusted evaluator explanation/);
  const standalone = await context.newPage();
  await standalone.setContent(downloadedHtml);
  await expect(standalone.locator(".guest-candidate-score .score")).toHaveText(["82", "50"]);
  await expect(standalone.locator(".rating-rationale .explanation-text")).toHaveText(legacyExplanation);
  await expect(standalone.locator(".rating-skill-group--met .rating-sources blockquote")).toBeVisible();
  assert.equal(await standalone.locator("button, script, .report-dashboard, .guest-actions").count(), 0);
  await standalone.close();
  const format = page.getByRole("combobox", { name: "Формат отчёта", exact: true });
  const chooseFormat = async (extension: string) => {
    await format.click();
    await page.getByRole("listbox").getByRole("option", { name: new RegExp(`^${extension}`, "i") }).click();
  };
  for (const extension of ["json", "csv", "txt"]) {
    await chooseFormat(extension);
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
    const file = await event;
    assert.equal(file.suggestedFilename(), `resume-report.${extension}`);
    await file.saveAs(`.qa/guest-report/report.${extension}`);
    const content = await readFile(`.qa/guest-report/report.${extension}`, "utf8");
    if (extension === "json") assert.deepEqual(JSON.parse(content), report);
    else {
      assert.match(content, /Второй/); assert.match(content, /Тестовый/);
      assert.ok(content.indexOf("Второй") < content.indexOf("Тестовый"));
    }
  }
  let popups = 0;
  page.on("popup", () => popups++);
  await page.evaluate(() => { window.print = () => { throw new Error("PDF export must not open printing"); }; });
  await chooseFormat("pdf");
  const pdfEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
  const pdfDownload = await pdfEvent;
  assert.equal(pdfDownload.suggestedFilename(), "resume-report.pdf");
  await pdfDownload.saveAs(".qa/guest-report/report.pdf");
  assert.ok((await PDFDocument.load(await readFile(".qa/guest-report/report.pdf"))).getPageCount() >= 2);
  assert.equal(popups, 0, "PDF export must not open a new window");
  await expect(page.locator("iframe")).toHaveCount(0);
  await chooseFormat("html");
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const processingPage = await context.newPage();
  processingPage.on("pageerror", error => errors.push(error.message));
  const liveId = randomUUID();
  await page.evaluate(id => localStorage.setItem("hr_guest_task", id), liveId);
  let liveReport = { ...report, task_id: liveId, status: "queued", candidate_count: 0, completed_count: 0, results: [] as typeof report.results };
  await processingPage.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/app/")) appRequests.push(path);
    const body = path === "/api/session" ? { mode: "guest" } : path.endsWith("/analysis/status") ? { available: true, message: "Анализ доступен." } : liveReport;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await processingPage.goto(process.env.TEST_BASE_URL || "http://localhost:3000");
  await expect(processingPage.locator(".guest-processing-badge")).toHaveText("В очереди на обработку");
  await expect(processingPage.getByRole("heading", { name: "Ожидаем результаты", exact: true })).toBeVisible();
  liveReport = { ...report, task_id: liveId, status: "processing", completed_count: 1, results: [report.results[0]] };
  await expect(processingPage.locator(".guest-processing-badge")).toHaveText("Обработка", { timeout: 6000 });
  await expect(processingPage.locator(".report-profile h2")).toHaveText("Тестовый Кандидат");
  const retainedSql = processingPage.locator(".report-table tbody tr").filter({ hasText: "SQL" });
  await retainedSql.locator("summary").click();
  liveReport = { ...report, task_id: liveId, status: "processing" };
  await expect(processingPage.locator(".report-candidate-button .report-score-ring-label strong")).toHaveText(["82", "50"], { timeout: 6000 });
  await expect(processingPage.locator(".report-profile h2")).toHaveText("Тестовый Кандидат");
  await expect(retainedSql.locator("blockquote")).toBeVisible();
  liveReport = { ...report, task_id: liveId, status: "partially_completed", errors: [{ file_id: randomUUID(), code: "TEXT_EXTRACTION_FAILED", message: "Не удалось обработать один файл." }] };
  await expect(processingPage.locator(".guest-processing-badge")).toHaveText("Готова часть отчёта", { timeout: 6000 });
  await expect(processingPage.getByText("Не удалось обработать один файл.", { exact: true })).toBeVisible();
  liveReport = { ...report, task_id: liveId, status: "failed", completed_count: 0, results: [] };
  liveReport.task_id = randomUUID();
  await processingPage.evaluate(id => localStorage.setItem("hr_guest_task", id), liveReport.task_id);
  await processingPage.reload();
  await expect(processingPage.locator(".guest-processing-badge")).toHaveText("Обработка завершилась ошибкой");
  await expect(processingPage.getByRole("heading", { name: "Нет готовых оценок", exact: true })).toBeVisible();
  await processingPage.close();
  allowDownload = false;
  await page.evaluate(at => { Date.now = () => at; }, Date.parse(report.expires_at) + 1);
  for (const extension of ["html", "csv", "json", "txt", "pdf"]) {
    await chooseFormat(extension);
    await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
    await expect(page.getByText("Срок доступа к данным завершён.", { exact: true })).toBeVisible();
  }
  assert.equal(downloads, 5, "expired tasks must not produce downloads in any format");
  assert.deepEqual(errors, []);
  assert.deepEqual(appRequests, [], "guest report must not access the authorized API");
  console.log("PASS guest dashboard: verified/legacy evidence, keyboard selection, full HTML/JSON/CSV/TXT/PDF export, live processing, retained selection and quotes, failed/partial states, mobile, expiry and guest isolation");
} finally { await browser.close(); }
