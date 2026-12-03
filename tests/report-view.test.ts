import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { candidateSummary, primaryEvaluation, rankedCandidates, requirementRows, type CandidateResult, type Evaluation } from "../apps/frontend/src/lib/report-view.js";
import type { GuestReport } from "../apps/frontend/src/lib/report-export.js";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/evidence-ratings.json", import.meta.url), "utf8"));
function evaluation(): Evaluation {
  const fixture = fixtures.find((value: { name: string }) => value.name === "unknown_is_not_absent");
  return structuredClone({ ...fixture.result.clusters[0].profiles[0], target_id: "target" });
}
function candidate(file_id: string, evaluations: Evaluation[]): CandidateResult {
  return { file_id, status: "completed", candidate: { last_name: "Тестовый", first_name: "Кандидат", middle_name: null, phone: null }, evaluations };
}

test("dashboard preserves unknown requirements, source locations and stop factors without treating missing evidence as absence", () => {
  const rating = evaluation(), before = structuredClone(rating);
  const rows = requirementRows(rating), summary = candidateSummary(rating);
  const python = rows.find(row => row.requirement === "Python")!;
  assert.equal(python.status, "unknown");
  assert.ok(python.notes.some(note => note.includes("Уточните")));
  assert.equal(summary.stops, "Требуют уточнения");
  const sql = rows.find(row => row.requirement === "SQL")!;
  assert.equal(sql.status, "met");
  assert.deepEqual(sql.evidence, rating.details!.criteria.find(row => row.requirement === "SQL")!.evidence);
  assert.deepEqual(rating, before);
});

test("dashboard ranks numeric zero above undefined scores and chooses the highest defined evaluation without mutating results", () => {
  const undefinedRating = evaluation(); undefinedRating.details!.score_status = "not_defined"; undefinedRating.score = 100;
  const zeroRating = { ...evaluation(), details: undefined, score: 0 };
  const numericRating = { ...evaluation(), details: undefined, score: 82 };
  const mixed = candidate("mixed", [undefinedRating, zeroRating, numericRating]);
  assert.equal(primaryEvaluation(mixed), numericRating);
  const results = [candidate("undefined", [undefinedRating]), candidate("zero", [zeroRating]), mixed];
  const before = structuredClone(results);
  assert.deepEqual(rankedCandidates({ results } as GuestReport).map(row => row.file_id), ["mixed", "zero", "undefined"]);
  assert.deepEqual(results, before);
});

test("legacy reports do not invent configured stop factors or detailed evidence", () => {
  const rating = { ...evaluation(), details: undefined, triggered_stop_factors: [] };
  assert.equal(candidateSummary(rating).stops, "Нет данных");
  assert.deepEqual(requirementRows(rating), []);
  assert.equal(candidateSummary({ ...rating, triggered_stop_factors: ["Нет сертификата"] }).stops, "Сработало: 1");
});
