/** Callout background presets (AFFiNE-style named colors). */
export const CALLOUT_BACKGROUNDS = [
  { id: 'grey', label: 'Grey', light: 'rgb(244 244 245)', dark: 'rgb(39 39 42)' },
  { id: 'blue', label: 'Blue', light: 'rgb(219 234 254)', dark: 'rgb(30 58 138 / 0.35)' },
  { id: 'green', label: 'Green', light: 'rgb(220 252 231)', dark: 'rgb(20 83 45 / 0.35)' },
  { id: 'yellow', label: 'Yellow', light: 'rgb(254 249 195)', dark: 'rgb(113 63 18 / 0.35)' },
  { id: 'red', label: 'Red', light: 'rgb(254 226 226)', dark: 'rgb(127 29 29 / 0.35)' },
  { id: 'purple', label: 'Purple', light: 'rgb(243 232 255)', dark: 'rgb(88 28 135 / 0.35)' },
] as const;

export type CalloutBackgroundId = (typeof CALLOUT_BACKGROUNDS)[number]['id'];

export const DEFAULT_CALLOUT_EMOJI = '💡';

export function calloutBackgroundStyle(id: string, dark: boolean): string {
  const preset = CALLOUT_BACKGROUNDS.find((p) => p.id === id) ?? CALLOUT_BACKGROUNDS[0];
  return dark ? preset.dark : preset.light;
}