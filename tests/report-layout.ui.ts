import assert from "node:assert/strict";
import { readFile, mkdir, copyFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { evaluateResultSchema } from "@hr/contracts";
import { PDFDocument } from "@cantoo/pdf-lib";

const directory = ".qa/report-option-1", phase = process.env.REPORT_QA_PHASE || "after";
await mkdir(directory, { recursive: true });
if (process.env.REPORT_REFERENCE) await copyFile(process.env.REPORT_REFERENCE, `${directory}/reference.png`);
const viewport = { width: 1672, height: 941 }; // Selected design's native dimensions; no external image is needed to run the test.
const fixtures = JSON.parse(await readFile(new URL("./fixtures/evidence-ratings.json", import.meta.url), "utf8"));
const template = fixtures.find((fixture: { name: string }) => fixture.name === "unknown_is_not_absent").result.clusters[0].profiles[0];
const source = "Python, FastAPI, PostgreSQL\nРазработка API на Python, 2021–2026\nСреднее профессиональное образование";
const quote = (value: string) => ({ quote: value, start: source.indexOf(value), end: source.indexOf(value) + value.length });
const criterion = (id: string, category: string, requirement: string, weight: number, status: string, credit: number, evidence: ReturnType<typeof quote>[]) => ({
  id, category, requirement, source: category === "keyword" ? "keywords" : category === "additional" ? "profile_comment" : category,
  optional: false, weight, status, credit, possible_credit: status === "unknown" ? 1 : credit, evidence,
});
const explanation = "Опыт разработки и Python подтверждены резюме. Образование соответствует частично. Дополнительные сведения не указаны.";
const details = { ...structuredClone(template.details), source_text_length: source.length,
  source_text_sha256: createHash("sha256").update(source).digest("hex"), coverage: 90, score_range: { min: 82, max: 92 },
  criteria: [
    criterion("keyword:0:0", "keyword", "Python", 1500, "met", 1, [quote("Python, FastAPI, PostgreSQL")]),
    criterion("keyword:1:0", "keyword", "FastAPI", 1500, "met", 1, [quote("Python, FastAPI, PostgreSQL")]),
    criterion("keyword:2:0", "keyword", "PostgreSQL", 1400, "met", 1, [quote("Python, FastAPI, PostgreSQL")]),
    { ...criterion("experience:0", "experience", "Опыт разработки от 3 лет", 3000, "met", 1, [quote("Разработка API на Python, 2021–2026")]), required_months: 36, experience_months: 60 },
    criterion("education:0", "education", "Образование", 1600, "partial", .5, [quote("Среднее профессиональное образование")]),
    criterion("additional:0", "additional", "Работа с высоконагруженными системами", 1000, "unknown", 0, []),
  ] };
const names = [["Иванов", "Алексей"], ["Петрова", "Мария"], ["Смирнов", "Сергей"], ["Соколова", "Анна"], ["Орлов", "Илья"], ["Волкова", "Елена"], ["Морозов", "Дмитрий"], ["Кузнецова", "Ольга"], ["Соколов", "Иван"], ["Попова", "Анна"]];
const scores = [82, 68, 45, 31, 29, 28, 27, 26, 25, 24], taskId = randomUUID();
const report = { task_id: taskId, selection_name: "Python-разработчик", status: "completed", source_count: 1, candidate_count: 10, completed_count: 10,
  expires_at: new Date(Date.now() + 7200000).toISOString(), errors: [],
  results: names.map(([last_name, first_name], index) => ({ file_id: randomUUID(), ...evaluateResultSchema.parse({ status: "completed",
    candidate: { last_name, first_name, middle_name: null, phone: null }, evaluations: [{ target_id: randomUUID(), score: scores[index],
      explanation: index ? "Оценка сформирована по сведениям резюме." : explanation,
      matched_keywords: index ? [] : ["Python", "FastAPI", "PostgreSQL"], triggered_stop_factors: [], ...(index ? {} : { details }),
      criteria: ["education", "experience", "keywords"].map(name => ({ name, status: "unknown", explanation: "Сводка из ответа API." })) }] }) })),
};
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || "msedge", headless: true });
try {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript(id => localStorage.setItem("hr_guest_task", id), taskId);
  const page = await context.newPage(), errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(new URL(route.request().url()).pathname === "/api/session" ? { mode: "guest" } : report) }));
  await page.goto(process.env.TEST_BASE_URL || "http://localhost:3000");
  const list = page.locator(".report-candidate-button"), detail = page.locator(".report-detail");
  await expect(list).toHaveCount(10);
  await expect(list.locator(".report-score-ring-label strong")).toHaveText(scores.map(String));
  await expect(list.first()).toHaveAttribute("aria-pressed", "true");
  await expect(detail.locator(".report-profile h2")).toHaveText("Иванов Алексей");
  await expect(detail.locator(".report-score-overview .report-score-ring-label strong")).toHaveText("82");
  await expect(detail.locator(".report-table tbody tr")).toHaveCount(7);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${directory}/${phase}-desktop.png` });
  const education = detail.locator(".report-table tbody tr").filter({ hasText: "Образование" }).first();
  await expect(education.locator(".report-status")).toHaveText("Частично");
  await education.locator("summary").click();
  await expect(education.locator("blockquote")).toHaveText("Среднее профессиональное образование");
  await expect(education.locator("figcaption")).toContainText("Символы");
  await page.getByRole("button", { name: "Показать подтверждения", exact: true }).click();
  await expect(detail.locator(".report-row-details[open]")).toHaveCount(7);
  await page.getByRole("button", { name: "Скрыть подтверждения", exact: true }).click();
  await expect(detail.locator(".report-row-details[open]")).toHaveCount(0);
  await page.getByRole("group", { name: "Разделы оценки", exact: true }).getByRole("button", { name: "Навыки", exact: true }).click();
  await expect(detail.locator(".report-table tbody tr")).toHaveCount(3);
  await page.getByRole("group", { name: "Тип требования", exact: true }).getByRole("button", { name: /Желательные/ }).click();
  await expect(detail.getByText("В этом разделе требований нет.", { exact: true })).toBeVisible();
  await page.getByRole("group", { name: "Разделы оценки", exact: true }).getByRole("button", { name: "Все требования", exact: true }).click();
  await list.nth(1).click();
  await expect(detail.locator(".report-profile h2")).toHaveText("Петрова Мария");
  await expect(detail.locator(".rating-rationale")).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Поиск кандидата", exact: true });
  await search.fill("ИВАНОВ");
  await expect(list).toHaveCount(1);
  await expect(detail.locator(".report-profile h2")).toHaveText("Иванов Алексей");
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
  await (await downloadEvent).saveAs(`${directory}/report.html`);
  const standalone = await context.newPage();
  await standalone.setContent(await readFile(`${directory}/report.html`, "utf8"));
  await expect(standalone.locator(".guest-candidate:visible")).toHaveCount(10);
  await expect(standalone.locator(".guest-candidate-score .score")).toHaveText(scores.map(String));
  await expect(standalone.locator(".rating-sources blockquote").first()).toBeVisible();
  assert.equal(await standalone.locator("button, script, .report-dashboard, .guest-actions").count(), 0);
  await standalone.close();
  await page.getByRole("combobox", { name: "Формат отчёта", exact: true }).click();
  await page.getByRole("option", { name: "PDF — документ", exact: true }).click();
  const pdfEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
  await (await pdfEvent).saveAs(`${directory}/report.pdf`);
  assert.ok((await PDFDocument.load(await readFile(`${directory}/report.pdf`))).getPageCount() >= 10, "PDF must contain every candidate even when search shows one");
  await page.getByRole("combobox", { name: "Формат отчёта", exact: true }).click();
  await page.getByRole("option", { name: "HTML — полный отчёт", exact: true }).click();
  await search.fill("нет такого кандидата");
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Нет результатов по запросу", exact: true })).toBeVisible();
  await search.fill("");
  await page.getByRole("combobox", { name: "Сортировка кандидатов", exact: true }).click();
  await page.getByRole("option", { name: "По имени", exact: true }).click();
  await expect(list.first()).toContainText("Волкова Елена");
  await page.getByRole("combobox", { name: "Фильтр по баллу", exact: true }).click();
  await page.getByRole("option", { name: "75–100", exact: true }).click();
  await expect(list).toHaveCount(1);
  await page.getByRole("combobox", { name: "Фильтр по баллу", exact: true }).click();
  await page.getByRole("option", { name: "Все баллы", exact: true }).click();
  await page.getByRole("combobox", { name: "Сортировка кандидатов", exact: true }).click();
  await page.getByRole("option", { name: "По убыванию балла", exact: true }).click();
  await list.first().click();
  const variantReport = structuredClone(report);
  const undefinedEvaluation = structuredClone(variantReport.results[0].evaluations[0]);
  undefinedEvaluation.target_id = randomUUID(); undefinedEvaluation.score = 100;
  undefinedEvaluation.details!.score_status = "not_defined";
  undefinedEvaluation.details!.criteria = [];
  undefinedEvaluation.details!.stop_factors = [];
  const zeroEvaluation = { ...structuredClone(undefinedEvaluation), target_id: randomUUID(), details: undefined, score: 0 };
  variantReport.results[0].evaluations.push(undefinedEvaluation, zeroEvaluation);
  const variants = await context.newPage();
  variants.on("pageerror", error => errors.push(error.message));
  await variants.route("**/api/**", async route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(variantReport) }));
  await variants.goto(process.env.TEST_BASE_URL || "http://localhost:3000");
  await expect(variants.locator(".report-score-overview .report-score-ring-label strong")).toHaveText("82");
  const evaluationSelect = variants.getByRole("combobox", { name: "Вариант оценки", exact: true });
  await evaluationSelect.click();
  await variants.getByRole("option", { name: "Оценка 2 · не определена", exact: true }).click();
  await expect(variants.locator(".report-score-overview .report-score-ring-label strong")).toHaveText("—");
  await expect(variants.locator(".report-candidate-button").first().locator(".report-score-ring-label strong")).toHaveText("82");
  await evaluationSelect.click();
  await variants.getByRole("option", { name: "Оценка 3 · 0 баллов", exact: true }).click();
  await expect(variants.locator(".report-score-overview .report-score-ring-label strong")).toHaveText("0");
  await variants.close();
  for (const width of [1366, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 941 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `dashboard must fit ${width}px`);
    await expect(page.getByRole("button", { name: "Скачать отчёт", exact: true })).toBeVisible();
    await expect(detail.locator(".report-profile h2")).toBeVisible();
    if (width === 390) await page.screenshot({ path: `${directory}/${phase}-mobile.png`, fullPage: true });
    if (width === 1366) await page.screenshot({ path: `${directory}/${phase}-laptop.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Новая отправка", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Оценка резюме", exact: true })).toBeVisible();
  const model = page.getByRole("combobox", { name: "Модель ИИ для анализа", exact: true });
  await expect(model).toHaveClass(/af-select__control/);
  await model.click();
  await expect(page.getByRole("option", { disabled: true })).toHaveText(["Qwen — скоро", "Llama — скоро", "Mistral — скоро"]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".guest-form .af-required")).toHaveCount(3);
  await page.getByRole("button", { name: "Оценить резюме", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Добавьте хотя бы одно обязательное требование");
  assert.deepEqual(errors, []);
  console.log("PASS dashboard: selection, scores, evidence table, disclosures, category/type filters, search, sorting, full export, empty states, responsive layout and return to required form");
} finally { await browser.close(); }
