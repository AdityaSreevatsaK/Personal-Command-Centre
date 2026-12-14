// Generic semantic token names; no product palette or external assets.
export const semanticTokens = ['surface', 'surfaceRaised', 'text', 'textMuted', 'accent', 'border', 'focus', 'danger'] as const;
export type SemanticToken = typeof semanticTokens[number];
export type ThemeTokens = Readonly<Record<SemanticToken, string>>;
export type Density = 'compact' | 'comfortable';
