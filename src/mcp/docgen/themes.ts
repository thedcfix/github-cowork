export type DocThemeName = 'executive_navy' | 'warm_editorial' | 'modern_slate' | 'forest_minimal';

export interface DocTheme {
  name: DocThemeName;
  primary: string;       // Hex without #
  secondary: string;
  accent: string;
  surfaceTint: string;
  zebraRow: string;
  border: string;
  textDark: string;
  textMuted: string;
  white: string;
  fontHeading: string;
  fontBody: string;
  chartPalette: string[];
}

export const DOC_THEMES: Record<DocThemeName, DocTheme> = {
  executive_navy: {
    name: 'executive_navy',
    primary: '1B365D',
    secondary: '2E6B9E',
    accent: 'C8963E',
    surfaceTint: 'F1F5F9',
    zebraRow: 'F8FAFC',
    border: 'CBD5E1',
    textDark: '1E293B',
    textMuted: '64748B',
    white: 'FFFFFF',
    fontHeading: 'Segoe UI',
    fontBody: 'Segoe UI',
    chartPalette: ['1B365D', '2E6B9E', 'C8963E', '4B8BBE', '7C9CB8', '94A3B8']
  },
  warm_editorial: {
    name: 'warm_editorial',
    primary: '262624',
    secondary: 'C66545',
    accent: 'D97757',
    surfaceTint: 'FAF6F0',
    zebraRow: 'FCFBF8',
    border: 'E4DDD3',
    textDark: '1F1E1D',
    textMuted: '6B6860',
    white: 'FFFFFF',
    fontHeading: 'Georgia',
    fontBody: 'Segoe UI',
    chartPalette: ['D97757', '262624', '8C6D46', '5C7C66', 'A67C52', '9E9A90']
  },
  modern_slate: {
    name: 'modern_slate',
    primary: '1E293B',
    secondary: '0D9488',
    accent: '0284C7',
    surfaceTint: 'F0FDFA',
    zebraRow: 'F8FAFC',
    border: 'CBD5E1',
    textDark: '0F172A',
    textMuted: '475569',
    white: 'FFFFFF',
    fontHeading: 'Segoe UI',
    fontBody: 'Segoe UI',
    chartPalette: ['0D9488', '1E293B', '0284C7', '6366F1', 'F59E0B', '64748B']
  },
  forest_minimal: {
    name: 'forest_minimal',
    primary: '1B4332',
    secondary: '40916C',
    accent: 'B08968',
    surfaceTint: 'F4F9F6',
    zebraRow: 'F9FCFA',
    border: 'D8E2DC',
    textDark: '1B2A24',
    textMuted: '52796F',
    white: 'FFFFFF',
    fontHeading: 'Georgia',
    fontBody: 'Segoe UI',
    chartPalette: ['1B4332', '40916C', 'B08968', '74C69D', '52796F', '95D5B2']
  }
};

export function getTheme(name?: string): DocTheme {
  if (name && name in DOC_THEMES) {
    return DOC_THEMES[name as DocThemeName];
  }
  return DOC_THEMES.executive_navy;
}

export function sanitizeFileName(name: string, ext: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 80);
  const base = clean || 'documento';
  return base.toLowerCase().endsWith(ext.toLowerCase()) ? base : `${base}${ext}`;
}
