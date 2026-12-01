import type { TrayIconContrast } from '../types';

/** Maps setting to icon file suffix (`*-light.ico` = bright on dark taskbars). */
export function trayIconFileTheme(
  contrast: TrayIconContrast | undefined,
  osTaskbarUsesDarkColors: boolean,
): 'light' | 'dark' {
  const mode = contrast ?? 'auto';
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return osTaskbarUsesDarkColors ? 'light' : 'dark';
}