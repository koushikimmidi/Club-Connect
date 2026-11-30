import { Timestamp, collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import { db } from './firebase';
import { Certificate, CertificateTemplate } from '../types';

/**
 * Certificates without file storage:
 *  - Admins design ONE template (`certificateTemplates/default`).
 *  - A certificate record holds only the details (name, event, date, verification code).
 *  - The PDF is drawn in the student's browser when they click Download.
 * Certificates are issued automatically every night by the Worker, or immediately by an
 * officer from the attendance screen.
 */

export const DEFAULT_TEMPLATE: CertificateTemplate = {
  templateId: 'default',
  name: 'Default',
  templateContent: '',
  placeholders: {},
  title: 'Certificate of Participation',
  body: 'This is to certify that {studentName} participated in {eventName}, organised by {clubName} on {eventDate}.',
  signatoryName: '',
  signatoryTitle: 'Club Coordinator',
  institutionName: 'ClubConnect',
  accentColor: '#6b0f1a',
};

export const PLACEHOLDERS = ['{studentName}', '{eventName}', '{clubName}', '{eventDate}'];

let cached: { at: number; t: CertificateTemplate } | null = null;

export async function getTemplate(force = false): Promise<CertificateTemplate> {
  if (!force && cached && Date.now() - cached.at < 10 * 60_000) return cached.t;
  try {
    const snap = await getDoc(doc(db, 'certificateTemplates', 'default'));
    const t = snap.exists() ? ({ ...DEFAULT_TEMPLATE, ...snap.data(), templateId: 'default' } as CertificateTemplate) : DEFAULT_TEMPLATE;
    cached = { at: Date.now(), t };
    return t;
  } catch {
    return DEFAULT_TEMPLATE;
  }
}

export async function saveTemplate(t: Partial<CertificateTemplate>): Promise<void> {
  const data = { ...DEFAULT_TEMPLATE, ...t, templateId: 'default', updatedAt: Timestamp.now() };
  await setDoc(doc(db, 'certificateTemplates', 'default'), data);
  cached = { at: Date.now(), t: data };
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [107, 15, 26];
}

export function fillBody(template: CertificateTemplate, cert: Pick<Certificate, 'studentName' | 'eventName' | 'clubName' | 'eventDate'>): string {
  const date = (cert.eventDate as any)?.toDate?.()?.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) || '';
  return (template.body || DEFAULT_TEMPLATE.body!)
    .replace(/\{studentName\}/g, cert.studentName || 'Student')
    .replace(/\{eventName\}/g, cert.eventName || 'the event')
    .replace(/\{clubName\}/g, cert.clubName || 'the club')
    .replace(/\{eventDate\}/g, date);
}

/** Draw the certificate as an A4 landscape PDF. */
type RGB = [number, number, number];

/** Draw the certificate as an A4 landscape PDF in the template's style. */
export function renderCertificatePdf(cert: Certificate, template: CertificateTemplate, verifyUrl?: string): jsPDF {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const A: RGB = hexToRgb(template.accentColor || '#6b0f1a');
  const B: RGB = hexToRgb(template.secondaryColor || '#c9a227');
  const W = 297, H = 210;
  const style = template.style || 'classic';
  const serif = style === 'elegant' ? 'times' : 'helvetica';
  let titleY = 60, nameY = 95, bodyY = 114, cx = W / 2, bodyW = 210;

  if (style === 'modern') {
    // bold side band with a second-colour stripe
    pdf.setFillColor(...A); pdf.rect(0, 0, 70, H, 'F');
    pdf.setFillColor(...B); pdf.rect(70, 0, 4, H, 'F');
    pdf.setTextColor(255, 255, 255); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13);
    pdf.text(pdf.splitTextToSize((template.institutionName || 'ClubConnect').toUpperCase(), 54), 35, 40, { align: 'center' });
    pdf.setFontSize(10); pdf.setFont('helvetica', 'normal');
    pdf.text(pdf.splitTextToSize(cert.clubName || '', 54), 35, H - 30, { align: 'center' });
    cx = 74 + (W - 74) / 2; bodyW = 180; titleY = 55; nameY = 92; bodyY = 112;
  } else if (style === 'elegant') {
    pdf.setFillColor(253, 250, 242); pdf.rect(0, 0, W, H, 'F');
    pdf.setDrawColor(...B); pdf.setLineWidth(1.6); pdf.rect(10, 10, W - 20, H - 20);
    pdf.setDrawColor(...A); pdf.setLineWidth(0.5); pdf.rect(15, 15, W - 30, H - 30);
    pdf.setFillColor(...B);
    for (const [x, y] of [[15, 15], [W - 15, 15], [15, H - 15], [W - 15, H - 15]]) {
      pdf.triangle(x, y, x + (x < W / 2 ? 18 : -18), y, x, y + (y < H / 2 ? 18 : -18), 'F');
    }
    pdf.setTextColor(...A); pdf.setFont('times', 'italic'); pdf.setFontSize(14);
    pdf.text(template.institutionName || 'ClubConnect', W / 2, 32, { align: 'center' });
    pdf.setDrawColor(...B); pdf.setLineWidth(0.8); pdf.line(W / 2 - 40, 37, W / 2 + 40, 37);
  } else if (style === 'minimal') {
    pdf.setFillColor(...A); pdf.rect(0, 0, W, 6, 'F');
    pdf.setFillColor(...B); pdf.rect(0, H - 6, W, 6, 'F');
    pdf.setTextColor(120, 120, 120); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11);
    pdf.text((template.institutionName || 'ClubConnect').toUpperCase(), 25, 28);
  } else {
    // classic: double frame + header band
    pdf.setDrawColor(...A); pdf.setLineWidth(3); pdf.rect(8, 8, W - 16, 194);
    pdf.setLineWidth(0.6); pdf.rect(13, 13, W - 26, 184);
    pdf.setFillColor(...A); pdf.rect(13, 13, W - 26, 22, 'F');
    pdf.setTextColor(255, 255, 255); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14);
    pdf.text((template.institutionName || 'ClubConnect').toUpperCase(), W / 2, 27, { align: 'center' });
  }

  // title
  pdf.setTextColor(...A);
  pdf.setFont(serif, 'bold');
  pdf.setFontSize(style === 'elegant' ? 34 : 30);
  pdf.text(template.title || 'Certificate of Participation', cx, titleY, { align: 'center' });

  // name
  pdf.setTextColor(30, 30, 30);
  pdf.setFont(serif, 'normal');
  pdf.setFontSize(13);
  pdf.text('This certificate is presented to', cx, nameY - 17, { align: 'center' });
  pdf.setFont(serif, style === 'elegant' ? 'bolditalic' : 'bold');
  pdf.setFontSize(28);
  pdf.text(cert.studentName || 'Student', cx, nameY, { align: 'center' });
  pdf.setDrawColor(...(style === 'classic' ? ([200, 200, 200] as RGB) : B));
  pdf.setLineWidth(0.6);
  pdf.line(cx - 70, nameY + 4, cx + 70, nameY + 4);

  // body
  pdf.setFont(serif, 'normal');
  pdf.setFontSize(14);
  pdf.setTextColor(40, 40, 40);
  pdf.text(pdf.splitTextToSize(fillBody(template, cert), bodyW), cx, bodyY, { align: 'center' });

  // signature
  const sx = W - 75;
  pdf.setDrawColor(60, 60, 60);
  pdf.line(sx - 35, 168, sx + 35, 168);
  pdf.setFontSize(11);
  pdf.setFont(serif, 'bold');
  pdf.setTextColor(30, 30, 30);
  pdf.text(template.signatoryName || cert.organizerSignature || '', sx, 175, { align: 'center' });
  pdf.setFont(serif, 'normal');
  pdf.text(template.signatoryTitle || '', sx, 181, { align: 'center' });

  // verification
  const vx = style === 'modern' ? 85 : 40;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(110, 110, 110);
  const issued = (cert.generatedAt as any)?.toDate?.()?.toLocaleDateString('en-IN') || '';
  pdf.text(`Issued ${issued}`, vx, 170);
  if (cert.verificationCode) pdf.text(`Verification code: ${cert.verificationCode}`, vx, 176);
  if (verifyUrl) pdf.text(pdf.splitTextToSize(`Verify at ${verifyUrl}`, 110), vx, 182);
  return pdf;
}

/** The template a certificate was issued with (a club's own design, or the campus default). */
export async function getTemplateById(templateId?: string): Promise<CertificateTemplate> {
  if (templateId && templateId.startsWith('club_')) {
    try {
      const snap = await getDoc(doc(db, 'certificateTemplates', templateId));
      if (snap.exists()) return { ...(await getTemplate()), ...snap.data(), templateId } as CertificateTemplate;
    } catch { /* fall back to the campus template */ }
  }
  return getTemplate();
}

/** A club's own certificate design, starting from the campus default if it has none yet. */
export async function getClubTemplate(clubId: string, clubName?: string): Promise<{ template: CertificateTemplate; saved: boolean }> {
  const base = await getTemplate(true);
  try {
    const snap = await getDoc(doc(db, 'certificateTemplates', `club_${clubId}`));
    if (snap.exists()) return { template: { ...base, ...snap.data(), templateId: `club_${clubId}` } as CertificateTemplate, saved: true };
  } catch { /* none yet */ }
  return {
    template: { ...base, templateId: `club_${clubId}`, clubId, style: base.style || 'classic', secondaryColor: base.secondaryColor || '#c9a227', autoIssue: false, signatoryName: base.signatoryName || '', signatoryTitle: base.signatoryTitle || 'President', institutionName: clubName || base.institutionName },
    saved: false,
  };
}

export async function saveClubTemplate(clubId: string, t: Partial<CertificateTemplate>): Promise<void> {
  const keep = ['name', 'title', 'body', 'signatoryName', 'signatoryTitle', 'institutionName', 'accentColor', 'secondaryColor', 'style', 'autoIssue'] as const;
  const data: Record<string, unknown> = { templateId: `club_${clubId}`, clubId, templateContent: '', placeholders: {}, updatedAt: Timestamp.now() };
  keep.forEach((k) => { if (t[k] !== undefined) data[k] = t[k]; });
  await setDoc(doc(db, 'certificateTemplates', `club_${clubId}`), data);
}

export async function downloadCertificate(cert: Certificate): Promise<void> {
  const template = await getTemplateById(cert.templateId);
  const verifyUrl = typeof window !== 'undefined' ? `${window.location.origin}/verify/${cert.certificateId}` : undefined;
  const pdf = renderCertificatePdf(cert, template, verifyUrl);
  pdf.save(`${(cert.eventName || 'certificate').replace(/[^a-zA-Z0-9-_]+/g, '_')}_certificate.pdf`);
}

function code(len = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(len)), (b) => chars[b % chars.length]).join('');
}

/**
 * Officer: issue certificates now for everyone checked in to an event.
 * Skips students who already have one. Returns how many were issued.
 */
export async function issueCertificatesForEvent(params: {
  eventId: string;
  eventName: string;
  clubName: string;
  eventDate: Timestamp;
  attendees: { userId: string; name: string }[];
  templateId?: string;
}): Promise<number> {
  const existing = await getDocs(query(collection(db, 'certificates'), where('eventId', '==', params.eventId)));
  const have = new Set(existing.docs.map((d) => (d.data() as any).studentId));
  const todo = params.attendees.filter((a) => !have.has(a.userId));

  for (let i = 0; i < todo.length; i += 400) {
    const batch = writeBatch(db);
    for (const a of todo.slice(i, i + 400)) {
      batch.set(doc(db, 'certificates', `${params.eventId}_${a.userId}`), {
        studentId: a.userId,
        eventId: params.eventId,
        studentName: a.name,
        eventName: params.eventName,
        clubName: params.clubName,
        eventDate: params.eventDate,
        organizerSignature: params.clubName,
        templateId: params.templateId || 'default',
        verificationCode: code(),
        pdfUrl: '',
        generatedAt: Timestamp.now(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: a.userId,
        type: 'ANNOUNCEMENT',
        title: 'Your certificate is ready 🎓',
        message: `Download your certificate for "${params.eventName}".`,
        data: { link: '/certificates', eventId: params.eventId },
        isRead: false,
        createdAt: Timestamp.now(),
        retryCount: 0,
      });
    }
    await batch.commit();
  }
  return todo.length;
}
