import { jsPDF } from 'jspdf';

/** Spreadsheet-safe CSV (quotes, newlines, and formula-injection guard). */
function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop Excel from treating text as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const text = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Simple paginated table PDF (no extra libraries). */
export function downloadPdfTable(title: string, headers: string[], rows: unknown[][], filename?: string): void {
  const pdf = new jsPDF({ orientation: headers.length > 5 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const colW = (pageW - margin * 2) / headers.length;
  let y = 18;

  const header = () => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setFillColor(107, 15, 26);
    pdf.setTextColor(255, 255, 255);
    pdf.rect(margin, y - 5, pageW - margin * 2, 7, 'F');
    headers.forEach((h, i) => pdf.text(String(h).slice(0, 28), margin + i * colW + 1.5, y));
    pdf.setTextColor(30, 30, 30);
    pdf.setFont('helvetica', 'normal');
    y += 7;
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(title, margin, 12);
  pdf.setFontSize(8);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`Generated ${new Date().toLocaleString('en-IN')} · ClubConnect`, pageW - margin, 12, { align: 'right' });
  y = 22;
  header();

  rows.forEach((r, idx) => {
    const cells = r.map((c) => pdf.splitTextToSize(c === null || c === undefined ? '' : String(c), colW - 3) as string[]);
    const lines = Math.min(3, Math.max(1, ...cells.map((c) => c.length)));
    const h = lines * 4 + 2;
    if (y + h > pageH - 10) {
      pdf.addPage();
      y = 16;
      header();
    }
    if (idx % 2 === 0) {
      pdf.setFillColor(246, 246, 248);
      pdf.rect(margin, y - 4, pageW - margin * 2, h, 'F');
    }
    pdf.setFontSize(8);
    cells.forEach((c, i) => pdf.text(c.slice(0, 3), margin + i * colW + 1.5, y));
    y += h;
  });
  pdf.save(filename || `${title.replace(/[^a-z0-9]+/gi, '_')}.pdf`);
}

export function ExportButtonsData(headers: string[], rows: unknown[][], name: string) {
  return {
    csv: () => downloadCsv(`${name}_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows),
    pdf: () => downloadPdfTable(name.replace(/_/g, ' '), headers, rows),
  };
}
