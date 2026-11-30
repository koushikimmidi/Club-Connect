import { createTheme, Theme } from '@mui/material/styles';

/**
 * MUI theme for the "Campus Pop" design, in light or dark mode. Colours come from the CSS variables in
 * index.css (which switch with <html data-theme="dark">), so every component follows the theme switch.
 */
const pop = (n = 4) => `${n}px ${n}px 0 var(--pop-shadow-color, var(--ink))`;

export function makeTheme(mode: 'light' | 'dark'): Theme {
  const dark = mode === 'dark';
  const shadow = (n: number) => (dark ? `${n}px ${n}px 0 #000` : pop(n));
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? '#7c66ff' : '#5b3fff', light: '#9a8aff', dark: '#4027d9', contrastText: '#ffffff' },
      secondary: { main: dark ? '#c2493d' : '#ff6b5c', contrastText: dark ? '#ffffff' : '#141414' },
      success: { main: '#1fa89f', contrastText: '#ffffff' },
      warning: { main: '#f5a524', contrastText: '#141414' },
      error: { main: '#e5484d', contrastText: '#ffffff' },
      info: { main: dark ? '#7c66ff' : '#5b3fff', contrastText: '#ffffff' },
      text: dark ? { primary: '#f1ece2', secondary: '#cfc8bb' } : { primary: '#141414', secondary: '#4a4740' },
      background: dark ? { default: '#121116', paper: '#1c1b22' } : { default: '#fbf7ee', paper: '#ffffff' },
      divider: dark ? '#2e2c35' : '#e7e1d3',
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
      h1: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800 },
      h2: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800 },
      h3: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800 },
      h4: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, letterSpacing: '-0.02em' },
      h5: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, letterSpacing: '-0.01em' },
      h6: { fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 700 },
      button: { fontWeight: 700, textTransform: 'none' },
    },
    components: {
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          rounded: { borderRadius: 14 },
          elevation1: { boxShadow: shadow(3), border: '2px solid var(--ink)' },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { borderRadius: 12, fontWeight: 700, textTransform: 'none' },
          contained: {
            border: '2px solid var(--ink)',
            boxShadow: shadow(3),
            '&:hover': { boxShadow: shadow(5), transform: 'translate(-1px, -1px)' },
            '&:active': { boxShadow: shadow(1), transform: 'translate(2px, 2px)' },
            '&.Mui-disabled': { borderColor: 'var(--border-strong)', boxShadow: 'none' },
          },
          outlined: {
            borderWidth: 2,
            borderColor: 'var(--ink)',
            color: 'var(--ink)',
            background: 'var(--bg-card)',
            '&:hover': { borderWidth: 2, borderColor: 'var(--ink)', background: 'var(--sun-soft)', boxShadow: shadow(3) },
          },
        },
      },
      MuiCard: {
        styleOverrides: { root: { border: '2px solid var(--ink)', boxShadow: shadow(4), borderRadius: 14 } },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 700, borderRadius: 999 },
          outlined: { borderWidth: 2, borderColor: 'var(--ink)' },
          colorPrimary: { border: '1.5px solid var(--ink)' },
          colorSecondary: { border: '1.5px solid var(--ink)' },
          colorSuccess: { border: '1.5px solid var(--ink)' },
          colorWarning: { border: '1.5px solid var(--ink)' },
          colorError: { border: '1.5px solid var(--ink)' },
        },
      },
      MuiTabs: {
        styleOverrides: { indicator: { height: 4, borderRadius: 4, backgroundColor: 'var(--indigo)' } },
      },
      MuiTab: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 700, '&.Mui-selected': { color: 'var(--ink)' } } },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 12,
            background: 'var(--bg-card)',
            '& .MuiOutlinedInput-notchedOutline': { borderWidth: 2, borderColor: 'var(--border-strong)' },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--ink)' },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--indigo)', borderWidth: 2 },
          },
        },
      },
      MuiDialog: {
        styleOverrides: { paper: { border: '2px solid var(--ink)', boxShadow: shadow(8), borderRadius: 18, background: 'var(--bg-card)' } },
      },
      MuiMenu: {
        styleOverrides: { paper: { border: '2px solid var(--ink)', boxShadow: shadow(4), borderRadius: 12 } },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 12, border: '2px solid var(--ink)', fontWeight: 500, color: 'var(--ink)' },
          standardInfo: { background: 'var(--indigo-soft)', color: 'var(--ink)' },
          standardSuccess: { background: 'var(--mint-soft)', color: 'var(--ink)' },
          standardWarning: { background: 'var(--sun-soft)', color: 'var(--ink)' },
          standardError: { background: 'var(--coral-soft)', color: 'var(--ink)' },
        },
      },
      MuiLinearProgress: {
        styleOverrides: { root: { borderRadius: 999, border: '1.5px solid var(--ink)', backgroundColor: 'var(--bg-card)' } },
      },
      MuiTooltip: {
        styleOverrides: { tooltip: { background: 'var(--ink)', color: 'var(--paper)', fontWeight: 600, fontSize: 12, borderRadius: 8 } },
      },
      MuiAccordion: {
        styleOverrides: { root: { border: '2px solid var(--ink) !important', boxShadow: shadow(3) } },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: 'none', fontWeight: 700, border: '2px solid var(--ink)', color: 'var(--ink)',
            '&.Mui-selected': { background: 'var(--sun)', color: 'var(--ink)', '&:hover': { background: 'var(--sun)' } },
          },
        },
      },
      MuiTableCell: {
        styleOverrides: { root: { borderBottomColor: 'var(--border-light)' } },
      },
    },
  });
}

/** Light theme (kept for code that imports `theme` directly). */
export const theme = makeTheme('light');
