import type { TrayIconContrast } from '../types';

/** Tray file theme: light = white glyph, dark = dark glyph. */
export function trayIconFileTheme(
  contrast: TrayIconContrast | undefined,
  osTaskbarUsesDarkColors: boolean,
): 'light' | 'dark' {
  const mode = contrast ?? 'auto';
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return osTaskbarUsesDarkColors ? 'light' : 'dark';
}