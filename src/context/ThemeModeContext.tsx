import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ThemeProvider, CssBaseline } from '@mui/material';
import { makeTheme } from '../theme';

type Mode = 'light' | 'dark';
interface ThemeModeValue { mode: Mode; setMode: (m: Mode) => void; toggle: () => void }
const ThemeModeContext = createContext<ThemeModeValue>({ mode: 'light', setMode: () => undefined, toggle: () => undefined });

const KEY = 'cc_theme';
const readStored = (): Mode => {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
};

/**
 * Site-wide light / dark mode. Sets <html data-theme> (CSS variables in index.css) and the MUI theme together,
 * remembers the choice on this device, and (via `onChange`) lets the signed-in user's profile keep it in sync.
 */
export const ThemeModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<Mode>(readStored);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode);
    try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
  }, [mode]);

  const setMode = useCallback((m: Mode) => setModeState(m), []);
  const toggle = useCallback(() => setModeState((m) => (m === 'dark' ? 'light' : 'dark')), []);
  const muiTheme = useMemo(() => makeTheme(mode), [mode]);
  const value = useMemo(() => ({ mode, setMode, toggle }), [mode, setMode, toggle]);

  return (
    <ThemeModeContext.Provider value={value}>
      <ThemeProvider theme={muiTheme}>
        <CssBaseline enableColorScheme={false} />
        {children}
      </ThemeProvider>
    </ThemeModeContext.Provider>
  );
};

export const useThemeMode = () => useContext(ThemeModeContext);
