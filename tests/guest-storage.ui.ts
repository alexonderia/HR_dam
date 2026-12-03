import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import type { GuestReport } from "../apps/frontend/src/lib/report-export.js";

const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || "chrome", headless: true });
const base = process.env.TEST_BASE_URL || "http://localhost:13001";
const report: GuestReport = { task_id: randomUUID(), selection_name: "Сохранённый подбор", status: "completed", source_count: 1,
  candidate_count: 0, completed_count: 0, expires_at: new Date(Date.now() + 48 * 3600000).toISOString(), results: [], errors: [] };
try {
  const context = await browser.newContext();
  await context.addInitScript(id => { if (!localStorage.getItem("hr_guest_task")) localStorage.setItem("hr_guest_task", id); }, report.task_id);
  const page = await context.newPage();
  let received = 0, reads = 0, released = false, allowAck = false;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/analysis/status")) return route.fulfill({ json: { available: true } });
    if (path.endsWith("/received")) {
      if (!allowAck) return route.fulfill({ status: 503, json: { error: "Synthetic connection failure" } });
      received++; released = true;
      return route.fulfill({ status: 202, json: { received: true } });
    }
    reads++;
    return route.fulfill({ status: released ? 410 : 200, json: released ? { error: "Серверная копия удалена." } : report });
  });
  await page.goto(base);
  await expect(page.locator(".guest-processing-badge")).toHaveText("Готово");
  const cache = () => page.evaluate(async id => {
    return new Promise<{ server_pending: boolean; report: GuestReport } | undefined>((resolve, reject) => {
      const open = indexedDB.open("hr-guest-reports", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction("reports"), get = tx.objectStore("reports").get(id);
        get.onsuccess = () => resolve(get.result);
        tx.oncomplete = () => db.close();
      };
    });
  }, report.task_id);
  await expect.poll(async () => (await cache())?.server_pending).toBe(true);
  assert.equal(received, 0);
  assert.deepEqual((await cache())?.report, report);
  // An ACK that failed over the network is retried without fetching the report.
  allowAck = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => received).toBeGreaterThan(0);
  await expect.poll(async () => (await cache())?.server_pending).toBe(false);
  const before = reads;
  await page.reload();
  await expect(page.locator(".guest-processing-badge")).toHaveText("Готово");
  assert.equal(reads, before, "a reload must use the browser copy after server deletion");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать отчёт", exact: true }).click();
  assert.equal((await downloading).suggestedFilename(), "resume-report.html");
  assert.equal(reads, before, "export must not depend on an acknowledged server copy");
  await page.getByRole("button", { name: "Новая отправка", exact: true }).click();
  await expect(page.getByRole("region", { name: "Сохранённые отчёты" })).toBeVisible();
  await page.getByRole("button", { name: report.selection_name!, exact: true }).click();
  await expect(page.locator(".guest-processing-badge")).toHaveText("Готово");
  // Expired records are removed on opening; they cannot be exported again.
  await page.evaluate(async id => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("hr-guest-reports", 1);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction("reports", "readwrite"), store = tx.objectStore("reports"), get = store.get(id);
        get.onsuccess = () => store.put({ ...get.result, report: { ...get.result.report, expires_at: new Date(0).toISOString() } });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onabort = () => reject(tx.error);
      };
    });
  }, report.task_id);
  await page.reload();
  await expect(page.getByText("Серверная копия удалена.", { exact: true })).toBeVisible();
  assert.equal(await cache(), undefined);
  await expect(page.getByRole("button", { name: "Скачать отчёт", exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  await context.close();

  const blocked = await browser.newContext();
  await blocked.addInitScript(id => {
    localStorage.setItem("hr_guest_task", id);
    Object.defineProperty(window, "indexedDB", { get() { throw new DOMException("Synthetic storage denial", "SecurityError"); } });
  }, report.task_id);
  const denied = await blocked.newPage(); let badAck = 0;
  await denied.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/received")) badAck++;
    await route.fulfill({ json: path.endsWith("/analysis/status") ? { available: true } : report });
  });
  await denied.goto(base);
  await expect(denied.getByText(/Не удалось сохранить отчёт в браузере/)).toBeVisible();
  assert.equal(badAck, 0, "storage failure must leave the server copy intact");
  await blocked.close();

  const removed = await browser.newContext();
  await removed.addInitScript(id => localStorage.setItem("hr_guest_task", id), report.task_id);
  const deletion = await removed.newPage(); let deletedReads = 0;
  await deletion.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/analysis/status")) return route.fulfill({ json: { available: true } });
    if (path.endsWith("/received")) return route.fulfill({ status: 202, json: { received: true } });
    deletedReads++;
    await route.fulfill({ json: report });
  });
  await deletion.goto(base);
  await expect.poll(() => deletion.evaluate(async id => new Promise<boolean>(resolve => {
    const open = indexedDB.open("hr-guest-reports", 1);
    open.onsuccess = () => { const db = open.result, tx = db.transaction("reports"), get = tx.objectStore("reports").get(id);
      get.onsuccess = () => resolve(get.result?.server_pending === false); tx.oncomplete = () => db.close(); };
  }), report.task_id)).toBe(true);
  const deletionBefore = deletedReads;
  await deletion.getByRole("button", { name: "Удалить данные", exact: true }).click();
  await expect(deletion.getByRole("button", { name: "Оценить резюме", exact: true })).toBeVisible();
  assert.equal(deletedReads, deletionBefore, "an acknowledged browser report can be deleted without contacting the server");
  await expect(deletion.getByRole("region", { name: "Сохранённые отчёты" })).toHaveCount(0);
  await removed.close();
  console.log("PASS browser persistence, ACK ordering/retry, reload and export after server removal, history, expiry, storage failure and local deletion");
} finally { await browser.close(); }
