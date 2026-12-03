import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reportCsv, reportText, reportDataFile, type GuestReport } from "../apps/frontend/src/lib/report-export.js";

const rating = (score: number) => ({ target_id: `target-${score}`, score, explanation: "Опыт подтверждён.\nНужны уточнения.",
  criteria: ["education", "experience", "keywords"].map(name => ({ name, status: "unknown", explanation: "Не указано" })),
  matched_keywords: ["SQL"], triggered_stop_factors: [] });
function sample(): GuestReport {
  return {
    task_id: "test-task", status: "partially_completed", source_count: 3, candidate_count: 2, completed_count: 2,
    expires_at: "2026-12-03T15:00:00Z",
    results: [
      { file_id: "first", status: "completed", candidate: { last_name: "Первый", first_name: null, middle_name: null, phone: null }, evaluations: [rating(20)] },
      { file_id: "second", status: "completed", candidate: { last_name: 'Второй; "Кандидат"', first_name: null, middle_name: null, phone: null }, evaluations: [rating(90), rating(60)] },
    ] as GuestReport["results"],
    errors: [{ file_id: "third", code: "INVALID_FILE", message: "Файл повреждён; повторите загрузку." }],
  };
}

test("CSV exports every evaluation in candidate rank order, quotes delimiters and retains partial-report errors", () => {
  const report = sample(), before = structuredClone(report), csv = reportCsv(report);
  assert.ok(csv.startsWith("\uFEFF"), "Excel needs a UTF-8 BOM for Cyrillic");
  assert.ok(csv.indexOf("target-90") < csv.indexOf("target-60"));
  assert.ok(csv.indexOf("target-60") < csv.indexOf("target-20"));
  assert.match(csv, /"Второй; ""Кандидат"""/);
  assert.match(csv, /"Опыт подтверждён\.\nНужны уточнения\."/);
  assert.match(csv, /"Ошибка";.*INVALID_FILE: Файл повреждён; повторите загрузку\./);
  assert.match(csv, /Готова часть отчёта/);
  assert.deepEqual(report, before);
});

test("CSV neutralizes spreadsheet formulas in candidate names, explanations and errors", () => {
  for (const dangerous of ["=1+2", "+1+2", "-1+2", "@SUM(1)", " \t=1+2", "\r\n+1+2"]) {
    const report = sample();
    report.results[0].candidate.last_name = dangerous;
    report.results[0].evaluations[0].explanation = dangerous;
    report.errors[0].file_id = dangerous;
    assert.ok(reportCsv(report).includes(`"'${dangerous}"`));
  }
});

test("TXT includes all evaluations, metadata and errors; JSON preserves the complete API report", () => {
  const report = sample(), txt = reportText(report);
  assert.ok(txt.indexOf("target-90") < txt.indexOf("target-20"));
  for (const target of ["target-20", "target-90", "target-60"]) assert.ok(txt.includes(target));
  assert.match(txt, /18:00:00 МСК/);
  assert.match(txt, /INVALID_FILE.*Файл повреждён/);
  assert.match(txt, /SQL/);
  assert.deepEqual(JSON.parse(reportDataFile(report, "json").content), report);
});

test("exports use verified evidence and keep an undefined score distinct from zero", () => {
  const fixtures = JSON.parse(readFileSync(new URL("./fixtures/evidence-ratings.json", import.meta.url), "utf8"));
  const report = sample();
  const fixture = fixtures.find((value: { name: string }) => value.name === "unknown_is_not_absent");
  const { id: _id, ...evidenceRating } = fixture.result.clusters[0].profiles[0];
  report.results[0].evaluations = [{ ...report.results[0].evaluations[0], ...evidenceRating, explanation: "Untrusted explanation" }];
  assert.doesNotMatch(reportText(report), /Untrusted explanation/);
  assert.doesNotMatch(reportCsv(report), /Untrusted explanation/);
  report.results[0].evaluations[0].details!.score_status = "not_defined";
  assert.match(reportText(report), /Основная оценка: Оценка не определена\n/);
  assert.match(reportCsv(report), /"Оценка не определена"/);
  report.results[0].evaluations = [rating(0)] as GuestReport["results"][number]["evaluations"];
  assert.match(reportText(report), /Основная оценка: 0 из 100/);
});

test("empty and failed reports can be exported without inventing evaluations", () => {
  const report = { ...sample(), status: "failed", candidate_count: 0, completed_count: 0, results: [] };
  assert.match(reportText(report), /Обработка завершилась ошибкой/);
  assert.doesNotMatch(reportText(report), /Основная оценка:/);
  assert.match(reportCsv(report), /"Ошибка"/);
});
