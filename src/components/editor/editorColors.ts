export const TEXT_COLOR_OPTIONS = [
  { label: 'Default color', value: '' },
  { label: 'Red', value: '#e03131' },
  { label: 'Orange', value: '#fd7e14' },
  { label: 'Yellow', value: '#fcc419' },
  { label: 'Green', value: '#2f9e44' },
  { label: 'Teal', value: '#0c8599' },
  { label: 'Blue', value: '#1971c2' },
  { label: 'Purple', value: '#9c36b5' },
  { label: 'Grey', value: '#868e96' },
] as const;

export const BACKGROUND_COLOR_OPTIONS = [
  { label: 'Default background', value: '' },
  { label: 'Red', value: '#ffc9c9' },
  { label: 'Orange', value: '#ffd8a8' },
  { label: 'Yellow', value: '#ffec99' },
  { label: 'Green', value: '#b2f2bb' },
  { label: 'Teal', value: '#96f2d7' },
  { label: 'Blue', value: '#a5d8ff' },
  { label: 'Purple', value: '#eebefa' },
  { label: 'Grey', value: '#e9ecef' },
  { label: 'Black', value: '#000000' },
] as const;

/** @deprecated use TEXT_COLOR_OPTIONS */
export const TEXT_COLOR_SWATCHES = TEXT_COLOR_OPTIONS.map((o) => ({
  label: o.label.replace('Default color', 'Default'),
  value: o.value,
}));

/** @deprecated use BACKGROUND_COLOR_OPTIONS */
export const HIGHLIGHT_SWATCHES = BACKGROUND_COLOR_OPTIONS.map((o) => ({
  label: o.label.replace('Default background', 'None'),
  value: o.value,
}));