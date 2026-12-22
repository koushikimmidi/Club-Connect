import { Timestamp } from 'firebase/firestore';
import { Event, EventStatus } from '../types';
import { eventRepository } from '../repositories/eventRepository';
import { qrCodeGenerator } from './qrCodeGenerator';
import { catalogService } from './catalogService';
import type { PdfPageText } from '../utils/calendarPdfParser';
import { CalendarImportDraft, localDateTime } from '../utils/calendarImportHelpers';

export * from '../utils/calendarImportHelpers';

const MAX_PDF_BYTES = 15 * 1024 * 1024;

/** Reads the positioned text of every page of a PDF in the browser (nothing is uploaded). */
export async function readPdfText(file: File): Promise<PdfPageText[]> {
    if (file.size > MAX_PDF_BYTES) throw new Error('That PDF is larger than 15 MB.');
    const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!looksPdf) throw new Error('Please choose a PDF file.');

    const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    try {
        const pages: PdfPageText[] = [];
        for (let n = 1; n <= Math.min(doc.numPages, 40); n++) {
            const page = await doc.getPage(n);
            const vp = page.getViewport({ scale: 1 });
            const content = await page.getTextContent();
            pages.push({
                items: content.items
                    .filter((i): i is typeof i & { str: string; transform: number[]; width: number } => 'str' in i)
                    .map((i) => ({ str: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width })),
            });
        }
        return pages;
    } finally {
        doc.destroy();
    }
}

/**
 * Creates one event per draft. Club members are NOT notified one by one (a year of events would flood
 * them); the events simply appear in the calendar and the event lists.
 */
export async function createCalendarEvents(
    drafts: CalendarImportDraft[],
    opts: { capacity: number; sourceTitle: string },
    onProgress?: (done: number, total: number) => void,
): Promise<{ created: number; failed: { title: string; error: string }[] }> {
    let created = 0;
    const failed: { title: string; error: string }[] = [];
    for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        try {
            const start = localDateTime(d.date, d.start);
            const end = localDateTime(d.date, d.end);
            const description = `${d.title}: ${d.slotLabel.toLowerCase()} session from the ${opts.sourceTitle}.`
                + (d.tentative ? ' The date is tentative and may change.' : '');
            const data: Omit<Event, 'eventId'> = {
                clubId: d.clubId,
                clubName: d.clubName,
                name: d.title.trim(),
                description,
                type: d.type,
                startTime: Timestamp.fromDate(start),
                endTime: Timestamp.fromDate(end),
                venueId: '',
                venueStatus: 'NONE',
                capacity: opts.capacity,
                registeredCount: 0,
                tags: ['calendar', d.slotLabel.toLowerCase().replace(/\s+/g, '-'), ...(d.tentative ? ['tentative'] : [])],
                status: EventStatus.ACTIVE,
                // Venue and registration deadline are decided later (shown as "Not yet decided" / "To be decided").
                location: '',
                scheduleSource: 'CALENDAR_PDF',
                qrCodeData: '',
                createdAt: Timestamp.now(),
            };
            const ev = await eventRepository.createEvent(data);
            const qr = qrCodeGenerator.generateQRCode(ev);
            await eventRepository.updateEvent(ev.eventId, { qrCodeData: qr.qrCodeData });
            created++;
        } catch (e: any) {
            failed.push({ title: d.title, error: e?.message || 'Could not save' });
        }
        onProgress?.(i + 1, drafts.length);
    }
    if (created) await catalogService.refreshShared();
    return { created, failed };
}
