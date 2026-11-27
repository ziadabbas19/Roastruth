export const coverPresets = [
    'mountains',
    'ocean',
    'stars',
    'gradient',
    'geometry',
    'forest',
    'twilight',
    'sunset',
    'clouds',
    'mono',
    'midnight',
    'solid'
] as const;
export type CoverPreset = (typeof coverPresets)[number];
export const defaultCover = 'mountains';
export const presetCoverPath = (preset: CoverPreset) => '/covers/' + preset + '.svg';
