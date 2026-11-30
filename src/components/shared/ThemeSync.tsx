import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useThemeMode } from '../../context/ThemeModeContext';
import { userRepository } from '../../repositories/userRepository';

/** Applies the signed-in user's saved dark-mode choice (so it follows them across devices). Renders nothing. */
export const ThemeSync: React.FC = () => {
  const { user } = useAuth();
  const { setMode } = useThemeMode();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!user || applied.current === user.userId) return;
    applied.current = user.userId;
    const saved = (user.preferences as any)?.darkMode;
    if (typeof saved === 'boolean') setMode(saved ? 'dark' : 'light');
  }, [user, setMode]);
  return null;
};

/** Dark mode on/off for the whole site, saved on this device and in the user's profile. */
export function useDarkMode(): [boolean, (on: boolean) => Promise<void>] {
  const { mode, setMode } = useThemeMode();
  const { user } = useAuth();
  const set = useCallback(async (on: boolean) => {
    setMode(on ? 'dark' : 'light');
    if (user) {
      await userRepository.updateUser(user.userId, { preferences: { ...(user.preferences || {}), darkMode: on } as any }).catch(() => undefined);
    }
  }, [setMode, user]);
  return [mode === 'dark', set];
}
