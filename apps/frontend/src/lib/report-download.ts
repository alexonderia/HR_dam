import reportStyles from "../styles/guest-report.css?inline";
import ratingStyles from "../styles/rating-analysis.css?inline";
import { reportDataFile, type GuestReport, type ReportFormat } from "./report-export";

function reportHtml(element: HTMLElement) {
  const document = window.document.implementation.createHTMLDocument("Отчёт об оценке резюме");
  document.documentElement.lang = "ru";
  const charset = document.createElement("meta"); charset.setAttribute("charset", "utf-8"); document.head.prepend(charset);
  const viewport = document.createElement("meta"); viewport.name = "viewport"; viewport.content = "width=device-width, initial-scale=1"; document.head.append(viewport);
  const style = document.createElement("style");
  style.textContent = `body{margin:0;font:16px/1.5 Arial,sans-serif;color:#161616;background:#fff}*{box-sizing:border-box}h1{font-size:28px}h3,h5,h6{break-after:avoid}.af-alert--warning{padding:12px;background:#fff6e8}main>.guest-report-title{margin-bottom:24px;border:0!important;padding:0!important}` + reportStyles + ratingStyles;
  document.head.append(style);
  const main = document.createElement("main"); main.className = "guest-page--report";
  const heading = element.closest(".guest-page--report")?.querySelector(".guest-report-title")?.cloneNode(true);
  const title = document.createElement("h1"); title.textContent = "Отчёт об оценке резюме";
  const report = element.cloneNode(true) as HTMLElement;
  report.removeAttribute("aria-live");
  report.querySelectorAll(".report-dashboard, .guest-actions, .guest-report-login, button, script").forEach(node => node.remove());
  report.querySelectorAll(".report-document").forEach(node => { node.removeAttribute("hidden"); node.removeAttribute("aria-hidden"); });
  report.querySelectorAll("[aria-live]").forEach(node => node.removeAttribute("aria-live"));
  report.querySelectorAll("details").forEach(node => { node.removeAttribute("hidden"); node.setAttribute("open", ""); });
  main.append(heading || title, report); document.body.append(main);
  return "<!doctype html>\n" + document.documentElement.outerHTML;
}

function saveBlob(blob: Blob, extension: string) {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a"); link.href = url; link.download = `resume-report.${extension}`;
  window.document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadReport(element: HTMLElement, report: GuestReport, format: ReportFormat = "html") {
  if (format === "pdf") {
    const { reportPdf } = await import("./report-pdf");
    saveBlob(await reportPdf(report), "pdf");
    return;
  }
  if (format === "html") { saveBlob(new Blob([reportHtml(element)], { type: "text/html;charset=utf-8" }), "html"); return; }
  const file = reportDataFile(report, format);
  saveBlob(new Blob([file.content], { type: file.mime }), format);
}
