import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { reportPdf } from "../apps/frontend/src/lib/report-pdf.js";
import type { GuestReport } from "../apps/frontend/src/lib/report-export.js";

function report(): GuestReport {
  const fixtures = JSON.parse(readFileSync(new URL("./fixtures/evidence-ratings.json", import.meta.url), "utf8"));
  const rating = fixtures.find((fixture: { name: string }) => fixture.name === "unknown_is_not_absent").result.clusters[0].profiles[0];
  return {
    task_id: "pdf-synthetic-task", selection_name: "Разработчик Python", status: "partially_completed",
    source_count: 3, candidate_count: 2, completed_count: 2, expires_at: "2026-12-03T15:00:00Z",
    results: [
      { file_id: "structured", status: "completed", candidate: { last_name: "Тестовый", first_name: "Кандидат", middle_name: null, phone: null },
        evaluations: [{ ...rating, target_id: "target-1", explanation: "Untrusted explanation" }] },
      { file_id: "legacy", status: "completed", candidate: { last_name: "Другой", first_name: "Кандидат", middle_name: null, phone: null },
        evaluations: [{ ...rating, target_id: "target-2", details: undefined, score: 82, explanation: "Пояснение сохранённой оценки." }] },
    ],
    errors: [{ file_id: "broken", code: "INVALID_FILE", message: "Файл повреждён." }],
  };
}

test("PDF generation creates a real multipage A4 document with embedded Unicode fonts and preserves report data", { timeout: 30000 }, async () => {
  const input = report(), before = structuredClone(input);
  const blob = await reportPdf(input), bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(blob.type, "application/pdf");
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), "%PDF-");
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 2);
  for (const page of pdf.getPages()) {
    assert.ok(Math.abs(page.getWidth() - 595.28) < 1);
    assert.ok(Math.abs(page.getHeight() - 841.89) < 1);
  }
  assert.ok(pdf.context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFDict && object.has(PDFName.of("ToUnicode"))), "Cyrillic text must have a Unicode mapping");
  assert.equal(pdf.catalog.has(PDFName.of("OpenAction")), false, "the PDF must not trigger printing when opened");
  assert.deepEqual(input, before);
  mkdirSync(".qa/pdf-export", { recursive: true });
  writeFileSync(".qa/pdf-export/report.pdf", bytes);
});

test("oversized requirement rows paginate and empty failed reports still produce a valid PDF", { timeout: 30000 }, async () => {
  const input = report();
  input.results[0].evaluations[0].details!.criteria[0].requirement = "Длинное требование для проверки переносов. ".repeat(250) + "КОНЕЦ_ДЛИННОГО_ТРЕБОВАНИЯ";
  const bytes = new Uint8Array(await (await reportPdf(input)).arrayBuffer());
  assert.ok((await PDFDocument.load(bytes)).getPageCount() > 3);
  mkdirSync(".qa/pdf-export", { recursive: true });
  writeFileSync(".qa/pdf-export/long-report.pdf", bytes);
  const failed = { ...report(), status: "failed", results: [], candidate_count: 0, completed_count: 0 };
  const failedBytes = new Uint8Array(await (await reportPdf(failed)).arrayBuffer());
  assert.equal((await PDFDocument.load(failedBytes)).getPageCount(), 1);
  writeFileSync(".qa/pdf-export/failed-report.pdf", failedBytes);
});
