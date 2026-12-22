import { createTheme, Theme } from '@mui/material/styles';

/**
 * MUI theme for the "Daylight" design in Club Connect crimson, in light (Daylight) or dark (Dusk) mode.
 * Colours come from the CSS variables in index.css (which switch with <html data-theme="dark">), so every
 * component follows the theme switch. Cards are translucent white glass with hairline borders and soft shadows.
 */
const card = 'var(--shadow-card), var(--card-inset)';

export function makeTheme(mode: 'light' | 'dark'): Theme {
  const dark = mode === 'dark';
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? '#C9325F' : '#A3133F', light: dark ? '#E891A8' : '#BC2A52', dark: dark ? '#A82650' : '#860F34', contrastText: '#ffffff' },
      secondary: { main: dark ? '#E891A8' : '#BC2A52', contrastText: dark ? '#2A0712' : '#ffffff' },
      success: { main: dark ? '#7FCBA0' : '#2F7A52', contrastText: dark ? '#0E2418' : '#ffffff' },
      warning: { main: dark ? '#E2B65A' : '#B07A12', contrastText: dark ? '#2A1E05' : '#ffffff' },
      error: { main: dark ? '#FF8A80' : '#B42318', contrastText: dark ? '#2A0705' : '#ffffff' },
      info: { main: dark ? '#E891A8' : '#A3133F', contrastText: dark ? '#2A0712' : '#ffffff' },
      text: dark ? { primary: '#F7EEF1', secondary: '#CDBEC4' } : { primary: '#1A1416', secondary: '#5E5458' },
      background: dark ? { default: '#130B0F', paper: '#1C1117' } : { default: '#F8F3F4', paper: '#FFFFFF' },
      divider: dark ? 'rgba(255,255,255,0.08)' : 'rgba(26,20,22,0.08)',
      action: dark ? { hover: 'rgba(255,255,255,0.05)', selected: 'rgba(255,255,255,0.09)' } : { hover: 'rgba(163,19,63,0.05)', selected: 'rgba(163,19,63,0.09)' },
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: "'Geist', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
      fontWeightBold: 600,
      h1: { fontWeight: 600, letterSpacing: '-0.04em' },
      h2: { fontWeight: 600, letterSpacing: '-0.04em' },
      h3: { fontWeight: 600, letterSpacing: '-0.035em' },
      h4: { fontWeight: 600, letterSpacing: '-0.03em' },
      h5: { fontWeight: 600, letterSpacing: '-0.025em' },
      h6: { fontWeight: 600, letterSpacing: '-0.02em' },
      subtitle1: { fontWeight: 500 },
      subtitle2: { fontWeight: 600 },
      button: { fontWeight: 500, textTransform: 'none', letterSpacing: 0 },
    },
    components: {
      MuiCssBaseline: { styleOverrides: { body: { fontVariantNumeric: 'normal' } } },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          rounded: { borderRadius: 20 },
          elevation1: {
            background: 'var(--bg-card)',
            border: '1px solid var(--line)',
            boxShadow: card,
            backdropFilter: 'blur(18px) saturate(140%)',
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            background: 'var(--bg-card)',
            border: '1px solid var(--line)',
            boxShadow: card,
            borderRadius: 20,
            backdropFilter: 'blur(18px) saturate(140%)',
          },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 10,
            fontWeight: 500,
            textTransform: 'none',
            minHeight: 36,
            transition: 'background-color .15s ease, box-shadow .15s ease, transform .15s ease',
            '&:focus-visible': { outline: '2px solid var(--crimson)', outlineOffset: 2 },
          },
          contained: {
            border: 0,
            '&:active': { transform: 'translateY(1px)' },
            '&.Mui-disabled': { boxShadow: 'none', opacity: 0.55 },
          },
          containedPrimary: {
            boxShadow: 'var(--shadow-accent)',
            '&:hover': { boxShadow: 'var(--shadow-accent)', transform: 'translateY(-1px)' },
          },
          outlined: {
            borderWidth: 1,
            borderColor: 'var(--line-strong)',
            color: 'var(--ink)',
            background: 'var(--bg-card)',
            '&:hover': { borderWidth: 1, borderColor: 'var(--line-strong)', background: 'var(--bg-card-hover)' },
          },
          text: { '&:hover': { background: 'var(--sidebar-hover)' } },
          sizeLarge: { minHeight: 44 },
        },
      },
      MuiIconButton: {
        styleOverrides: { root: { '&:focus-visible': { outline: '2px solid var(--crimson)', outlineOffset: 2 } } },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 500, borderRadius: 999, maxWidth: '100%' },
          outlined: { borderWidth: 1, borderColor: 'var(--line-strong)', background: 'var(--bg-card-hover)' },
          label: { overflow: 'hidden', textOverflow: 'ellipsis' },
        },
      },
      MuiTabs: {
        styleOverrides: { indicator: { height: 2, borderRadius: 2, backgroundColor: 'var(--crimson)' } },
      },
      MuiTab: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 500, color: 'var(--text-secondary)', '&.Mui-selected': { color: 'var(--ink)', fontWeight: 600 } } },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            background: 'var(--bg-input)',
            '& .MuiOutlinedInput-notchedOutline': { borderWidth: 1, borderColor: 'var(--line-strong)' },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: dark ? 'rgba(255,255,255,0.28)' : 'rgba(26,20,22,0.28)' },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--crimson)', borderWidth: 1.5 },
            '&.Mui-focused': { boxShadow: '0 0 0 4px rgba(163,19,63,0.10)' },
          },
        },
      },
      MuiInputLabel: { styleOverrides: { root: { fontWeight: 500 } } },
      MuiBackdrop: {
        styleOverrides: {
          root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: 'rgba(26,20,22,0.55)', backdropFilter: 'blur(3px)' } },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            border: '1px solid var(--line)',
            boxShadow: '0 40px 80px -30px rgba(20,10,14,0.55)',
            borderRadius: 20,
            background: 'var(--bg-dialog)',
            backdropFilter: 'none',
          },
        },
      },
      MuiDialogTitle: { styleOverrides: { root: { fontWeight: 600, letterSpacing: '-0.02em' } } },
      MuiDrawer: {
        styleOverrides: { paper: { background: 'var(--bg-dialog)', borderColor: 'var(--line)' } },
      },
      MuiMenu: {
        styleOverrides: { paper: { border: '1px solid var(--line)', boxShadow: '0 18px 40px -18px rgba(20,10,14,0.35)', borderRadius: 14, background: 'var(--bg-dialog)' } },
      },
      MuiPopover: {
        styleOverrides: { paper: { border: '1px solid var(--line)', borderRadius: 14, background: 'var(--bg-dialog)' } },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 14, border: '1px solid var(--line)', fontWeight: 500, color: 'var(--ink)' },
          standardInfo: { background: 'var(--crimson-50)', color: 'var(--ink)', '& .MuiAlert-icon': { color: 'var(--accent-text)' } },
          standardSuccess: { background: 'var(--mint-soft)', color: 'var(--ink)', '& .MuiAlert-icon': { color: 'var(--success)' } },
          standardWarning: { background: dark ? 'rgba(226,182,90,0.10)' : '#FBF3E2', color: 'var(--ink)', '& .MuiAlert-icon': { color: 'var(--warning)' } },
          standardError: { background: dark ? 'rgba(255,138,128,0.10)' : '#FCEDEB', color: 'var(--ink)', '& .MuiAlert-icon': { color: 'var(--danger)' } },
        },
      },
      MuiSnackbarContent: {
        styleOverrides: { root: { borderRadius: 12, background: dark ? '#2A1A21' : '#1A1416', color: '#F7EEF1' } },
      },
      MuiLinearProgress: {
        styleOverrides: { root: { borderRadius: 999, border: 0, backgroundColor: 'var(--crimson-100)' }, bar: { borderRadius: 999 } },
      },
      MuiTooltip: {
        styleOverrides: { tooltip: { background: dark ? '#2A1A21' : '#1A1416', color: '#F7EEF1', fontWeight: 500, fontSize: 12, borderRadius: 8 } },
      },
      MuiAccordion: {
        styleOverrides: { root: { border: '1px solid var(--line) !important', boxShadow: card, background: 'var(--bg-card)', '&:before': { display: 'none' } } },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: 'none', fontWeight: 500, border: '1px solid var(--line-strong)', color: 'var(--text-secondary)', background: 'var(--bg-card)',
            '&.Mui-selected': { background: 'var(--bg-card-solid)', color: 'var(--ink)', boxShadow: 'var(--pop-shadow-sm)', '&:hover': { background: 'var(--bg-card-solid)' } },
          },
        },
      },
      MuiAvatar: {
        styleOverrides: { root: { fontWeight: 600 }, colorDefault: { background: 'var(--crimson-100)', color: 'var(--crimson-700)' } },
      },
      MuiBadge: { styleOverrides: { badge: { fontWeight: 600 } } },
      MuiTableCell: {
        styleOverrides: { root: { borderBottomColor: 'var(--line)' }, head: { fontWeight: 600, color: 'var(--text-secondary)' } },
      },
      MuiListItemButton: {
        styleOverrides: { root: { borderRadius: 10, '&.Mui-selected': { background: 'var(--sidebar-active-bg)' } } },
      },
    },
  });
}

/** Light theme (kept for code that imports `theme` directly). */
export const theme = makeTheme('light');
