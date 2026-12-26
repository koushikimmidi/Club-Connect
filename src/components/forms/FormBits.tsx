/* Small pieces shared by the Forms screens of admins, club managers and students. */
import React, { useMemo } from 'react';
import { Box, Chip, SxProps, Theme, ThemeProvider, Typography } from '@mui/material';
import { alpha, createTheme, darken, lighten, useTheme } from '@mui/material/styles';
import { FormState, FormTiming, formState } from '../../utils/formLogic';
import { fmtWhen } from '../../services/formsService';

/** Colours a form can have. White text on each is easy to read. */
export const FORM_THEMES: Record<string, { label: string; color: string }> = {
    crimson: { label: 'Crimson', color: '#A3133F' },
    teal: { label: 'Teal', color: '#03787C' },
    blue: { label: 'Blue', color: '#1F5FBF' },
    violet: { label: 'Violet', color: '#5B44B8' },
    green: { label: 'Green', color: '#2F7A3E' },
    orange: { label: 'Orange', color: '#B4530A' },
    pink: { label: 'Pink', color: '#B0286F' },
    slate: { label: 'Slate', color: '#44505E' },
};
export const themeColor = (key: string) => (FORM_THEMES[key] || FORM_THEMES.crimson).color;

/**
 * Everything inside wears the form's colour: the app's crimson variables and MUI's primary colour are swapped for it.
 * It is also a size container, so the layout follows the width of the form itself (real phones and the phone preview).
 */
export const FormTheme: React.FC<{ theme: string; sx?: SxProps<Theme>; children: React.ReactNode }> = ({ theme, sx, children }) => {
    const outer = useTheme();
    const dark = outer.palette.mode === 'dark';
    const { inner, vars } = useMemo(() => {
        const c = themeColor(theme);
        if (c === FORM_THEMES.crimson.color) return { inner: outer, vars: {} }; // the app's own colour
        const tint = dark ? lighten(c, 0.4) : c;
        return {
            inner: createTheme(outer, { palette: { primary: { main: dark ? lighten(c, 0.35) : c, light: lighten(c, 0.3), dark: darken(c, 0.15), contrastText: '#fff' } } }),
            vars: {
                '--crimson': c,
                '--primary-dark': darken(c, 0.15),
                '--accent-text': dark ? lighten(c, 0.55) : c,
                '--crimson-50': alpha(tint, dark ? 0.12 : 0.07),
                '--crimson-100': alpha(tint, dark ? 0.2 : 0.14),
                '--crimson-200': alpha(tint, dark ? 0.32 : 0.28),
                '--shadow-accent': `0 10px 22px -12px ${alpha(c, 0.8)}`,
            },
        };
    }, [theme, outer, dark]);
    return (
        <ThemeProvider theme={inner}>
            <Box sx={[{ containerType: 'inline-size', ...vars }, ...(Array.isArray(sx) ? sx : [sx])]}>{children}</Box>
        </ThemeProvider>
    );
};

/** The coloured top of a form: its picture (if any), title and description. */
export const FormBanner: React.FC<{ form: { theme: string; coverUrl?: string; title: string; description?: string }; children?: React.ReactNode }> = ({ form, children }) => (
    <Box sx={{ borderRadius: '18px 18px 0 0', overflow: 'hidden' }}>
        {form.coverUrl && <Box component="img" src={form.coverUrl} alt="" sx={{ display: 'block', width: '100%', maxHeight: 240, objectFit: 'cover' }} />}
        <Box sx={{ background: 'var(--crimson)', color: '#fff', p: { xs: 2.5, sm: 3.5 } }}>
            <Typography component="h1" sx={{ fontWeight: 600, fontSize: { xs: '1.35rem', sm: '1.7rem' }, lineHeight: 1.25, letterSpacing: '-0.02em', color: '#fff !important' }}>{form.title}</Typography>
            {form.description && <Typography component="div" sx={{ mt: 1, whiteSpace: 'pre-wrap', opacity: 0.95, '& a': { color: '#fff', textDecoration: 'underline' } }}><Linked text={form.description} /></Typography>}
            {children}
        </Box>
    </Box>
);

/** Plain text in which web addresses can be clicked. */
export const Linked: React.FC<{ text: string }> = ({ text }) => (
    <>
        {text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/g).map((part, i) => (
            i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part
        ))}
    </>
);

const STATE: Record<FormState, { label: string; color: string; background: string }> = {
    DRAFT: { label: 'Draft', color: 'var(--text-secondary)', background: 'var(--paper-deep)' },
    SCHEDULED: { label: 'Not open yet', color: 'var(--warning)', background: 'rgba(176,122,18,0.12)' },
    OPEN: { label: 'Open', color: 'var(--mint-ink)', background: 'var(--mint-soft)' },
    ENDED: { label: 'Closed', color: 'var(--danger)', background: 'rgba(180,35,24,0.10)' },
    CLOSED: { label: 'Closed', color: 'var(--danger)', background: 'rgba(180,35,24,0.10)' },
};
export const StateChip: React.FC<{ state: FormState }> = ({ state }) => {
    const s = STATE[state];
    return <Chip size="small" label={s.label} sx={{ fontWeight: 600, color: s.color, background: s.background, flexShrink: 0 }} />;
};

/** "Closes 28 Dec 2026, 5:00 pm" and the like. */
export function timingText(f: FormTiming, now: number): string {
    switch (formState(f, now)) {
        case 'SCHEDULED': return `Opens ${fmtWhen(f.startAt)}`;
        case 'OPEN': return f.endAt ? `Closes ${fmtWhen(f.endAt)}` : '';
        case 'ENDED': return `Closed ${fmtWhen(f.endAt)}`;
        case 'CLOSED': return f.closedAt ? `Closed ${fmtWhen(f.closedAt)}` : 'Closed';
        default: return '';
    }
}

/** Prints one part of the page (or saves it as a PDF) in light colours, without the menus around it. */
export function printPart(el: HTMLElement | null, title: string): void {
    if (!el) return;
    const css = [...document.styleSheets].map((sheet) => {
        try { return [...sheet.cssRules].map((r) => r.cssText).join('\n'); } catch { return ''; } // a font sheet from another site
    }).join('\n');
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const page = frame.contentDocument!;
    page.title = title;
    const style = page.createElement('style');
    style.textContent = `${css}
        @page { margin: 14mm; }
        body { background: #fff !important; }
        body::before { display: none !important; }
        * { box-shadow: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .no-print { display: none !important; }
        .keep-together { break-inside: avoid; }`;
    page.head.appendChild(style);
    const copy = page.importNode(el, true) as HTMLElement;
    // Typed text and ticks live in the page's memory, not in its markup, so copy them across.
    const from = el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((to, i) => {
        to.value = from[i].value;
        if ('checked' in to) to.checked = (from[i] as HTMLInputElement).checked;
    });
    page.body.appendChild(copy);
    const pictures = [...page.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })));
    Promise.race([Promise.all(pictures), new Promise((r) => setTimeout(r, 3000))]).then(() => {
        frame.contentWindow!.onafterprint = () => frame.remove();
        // The browser suggests the page's title as the PDF's file name.
        const before = document.title;
        document.title = title;
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
        document.title = before;
        setTimeout(() => frame.remove(), 60_000);
    });
}
