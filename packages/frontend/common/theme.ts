export interface UnifiedThemeDescriptor {
  name: string
  label: string
  isDark: boolean
  codeMirrorTheme: 'default' | 'railscasts' | 'one-dark'
  background: string
  surface: string
  elevated: string
  border: string
  accent: string
}

export const UNIFIED_THEMES: readonly UnifiedThemeDescriptor[] = Object.freeze([
  // Light Themes
  {
    name: 'light',
    label: 'Classic Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#ffffff',
    surface: '#f8fafc',
    elevated: '#ffffff',
    border: '#e2e8f0',
    accent: '#2563eb'
  },
  {
    name: 'ayu-light',
    label: 'Ayu Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#fafafa',
    surface: '#f3f4f6',
    elevated: '#ffffff',
    border: '#e5e7eb',
    accent: '#399ee6'
  },
  {
    name: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#eff1f5',
    surface: '#e6e9ef',
    elevated: '#ffffff',
    border: '#ccd0da',
    accent: '#1e66f5'
  },
  {
    name: 'everforest-light',
    label: 'Everforest Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#fdf6e3',
    surface: '#f4f0d9',
    elevated: '#fefaf0',
    border: '#e0dcc7',
    accent: '#8da101'
  },
  {
    name: 'graphite',
    label: 'Graphite',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#f7f7f7',
    surface: '#eeeeee',
    elevated: '#ffffff',
    border: '#d4d4d4',
    accent: '#3b82f6'
  },
  {
    name: 'gruvbox-light',
    label: 'Gruvbox Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#fbf1c7',
    surface: '#f2e5bc',
    elevated: '#fdf6dd',
    border: '#d5c4a1',
    accent: '#458588'
  },
  {
    name: 'rose-pine-dawn',
    label: 'Rosé Pine Dawn',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#faf4ed',
    surface: '#fffaf3',
    elevated: '#ffffff',
    border: '#dfdad9',
    accent: '#56949f'
  },
  {
    name: 'solarized-light',
    label: 'Solarized Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#fdf6e3',
    surface: '#eee8d5',
    elevated: '#fffbf0',
    border: '#d9d2be',
    accent: '#268bd2'
  },
  {
    name: 'tokyo-night-light',
    label: 'Tokyo Night Light',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#d5d6db',
    surface: '#cbccd1',
    elevated: '#e1e2e7',
    border: '#b4b5bd',
    accent: '#2959aa'
  },
  {
    name: 'ulysses',
    label: 'Ulysses',
    isDark: false,
    codeMirrorTheme: 'default',
    background: '#f3f3f3',
    surface: '#eaeaea',
    elevated: '#ffffff',
    border: '#d8d8d8',
    accent: '#0c82c7'
  },

  // Dark Themes
  {
    name: 'dark',
    label: 'Classic Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#282828',
    surface: '#1f2023',
    elevated: '#2f3237',
    border: '#3e4249',
    accent: '#3b82f6'
  },
  {
    name: 'one-dark',
    label: 'One Dark',
    isDark: true,
    codeMirrorTheme: 'one-dark',
    background: '#282c34',
    surface: '#21252b',
    elevated: '#2c313c',
    border: '#3b4048',
    accent: '#61afef'
  },
  {
    name: 'ayu-dark',
    label: 'Ayu Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#0a0e14',
    surface: '#0f141c',
    elevated: '#151b24',
    border: '#252d3a',
    accent: '#39bae6'
  },
  {
    name: 'ayu-mirage',
    label: 'Ayu Mirage',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#1f2430',
    surface: '#191e28',
    elevated: '#242b38',
    border: '#333c4d',
    accent: '#5ccfe6'
  },
  {
    name: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#1e1e2e',
    surface: '#181825',
    elevated: '#26263a',
    border: '#313244',
    accent: '#89b4fa'
  },
  {
    name: 'cyberdream',
    label: 'Cyberdream',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#16181a',
    surface: '#111315',
    elevated: '#1e2124',
    border: '#2d3136',
    accent: '#5ea1ff'
  },
  {
    name: 'dracula',
    label: 'Dracula',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#282a36',
    surface: '#21222c',
    elevated: '#313442',
    border: '#44475a',
    accent: '#bd93f9'
  },
  {
    name: 'everforest-dark',
    label: 'Everforest Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#2d353b',
    surface: '#272e33',
    elevated: '#343f44',
    border: '#475258',
    accent: '#a7c080'
  },
  {
    name: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#282828',
    surface: '#1d2021',
    elevated: '#32302f',
    border: '#504945',
    accent: '#83a598'
  },
  {
    name: 'horizon-dark',
    label: 'Horizon Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#1c1e26',
    surface: '#16161c',
    elevated: '#232530',
    border: '#2e303e',
    accent: '#e95678'
  },
  {
    name: 'kanagawa',
    label: 'Kanagawa',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#1f1f28',
    surface: '#16161d',
    elevated: '#2a2a37',
    border: '#363646',
    accent: '#7e9cd8'
  },
  {
    name: 'material-dark',
    label: 'Material Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#34393f',
    surface: '#263238',
    elevated: '#37474f',
    border: '#455a64',
    accent: '#80cbc4'
  },
  {
    name: 'monokai-pro',
    label: 'Monokai Pro',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#2d2a2e',
    surface: '#221f22',
    elevated: '#363337',
    border: '#49464b',
    accent: '#ffd866'
  },
  {
    name: 'nightfox',
    label: 'Nightfox',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#192330',
    surface: '#131a24',
    elevated: '#212e3f',
    border: '#2b3b51',
    accent: '#719cd6'
  },
  {
    name: 'nord',
    label: 'Nord',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#2e3440',
    surface: '#242933',
    elevated: '#3b4252',
    border: '#434c5e',
    accent: '#88c0d0'
  },
  {
    name: 'oxocarbon-dark',
    label: 'Oxocarbon Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#161616',
    surface: '#111111',
    elevated: '#212121',
    border: '#333333',
    accent: '#78a9ff'
  },
  {
    name: 'palenight',
    label: 'Palenight',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#292d3e',
    surface: '#202331',
    elevated: '#32374d',
    border: '#414863',
    accent: '#82aaff'
  },
  {
    name: 'rose-pine',
    label: 'Rosé Pine',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#191724',
    surface: '#1f1d2e',
    elevated: '#26233a',
    border: '#403d52',
    accent: '#9ccfd8'
  },
  {
    name: 'rose-pine-moon',
    label: 'Rosé Pine Moon',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#232136',
    surface: '#2a273f',
    elevated: '#312e48',
    border: '#44415a',
    accent: '#9ccfd8'
  },
  {
    name: 'solarized-dark',
    label: 'Solarized Dark',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#002b36',
    surface: '#00212b',
    elevated: '#073642',
    border: '#194a57',
    accent: '#268bd2'
  },
  {
    name: 'synthwave-84',
    label: 'Synthwave 84',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#262335',
    surface: '#1e1b29',
    elevated: '#2f2b42',
    border: '#443e5e',
    accent: '#36f9f6'
  },
  {
    name: 'tokyo-night',
    label: 'Tokyo Night',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#1a1b26',
    surface: '#16161e',
    elevated: '#24283b',
    border: '#343b58',
    accent: '#7aa2f7'
  },
  {
    name: 'tokyo-night-storm',
    label: 'Tokyo Night Storm',
    isDark: true,
    codeMirrorTheme: 'railscasts',
    background: '#24283b',
    surface: '#1f2335',
    elevated: '#292e42',
    border: '#3b4261',
    accent: '#7aa2f7'
  }
])

const THEME_BY_ID: ReadonlyMap<string, UnifiedThemeDescriptor> = new Map(
  UNIFIED_THEMES.map((item) => [item.name, item])
)

export const railscastsThemes: readonly string[] = Object.freeze(
  UNIFIED_THEMES.filter((t) => t.codeMirrorTheme === 'railscasts').map((t) => t.name)
)

export const oneDarkThemes: readonly string[] = Object.freeze(
  UNIFIED_THEMES.filter((t) => t.codeMirrorTheme === 'one-dark').map((t) => t.name)
)

export const isDarkThemeId = (theme: unknown): theme is string => {
  return typeof theme === 'string' && THEME_BY_ID.get(theme)?.isDark === true
}

export const getThemeDescriptor = (theme: string | undefined): UnifiedThemeDescriptor => {
  return (theme && THEME_BY_ID.get(theme)) || THEME_BY_ID.get('light')!
}

export const resolveEffectiveThemeId = (opts: {
  theme?: string
  followSystemTheme?: boolean
  lightModeTheme?: string
  darkModeTheme?: string
  systemPrefersDark?: boolean
}): string => {
  if (opts.followSystemTheme) {
    return opts.systemPrefersDark ? opts.darkModeTheme || 'dark' : opts.lightModeTheme || 'light'
  }
  return opts.theme || 'light'
}

export const normalizeAppTheme = (theme: unknown, fallback = 'light'): string => {
  if (typeof theme === 'string' && theme.trim()) {
    return theme
  }
  return fallback
}

const DARK_FALLBACK_BACKGROUND = '#282828'
const LIGHT_FALLBACK_BACKGROUND = '#ffffff'

export const getThemeBackgroundColor = (theme: string | undefined): string => {
  const exact = typeof theme === 'string' ? THEME_BY_ID.get(theme)?.background : undefined
  if (exact) return exact
  return isDarkThemeId(theme) ? DARK_FALLBACK_BACKGROUND : LIGHT_FALLBACK_BACKGROUND
}

export const toOpaqueHexColor = (color: unknown, fallback = LIGHT_FALLBACK_BACKGROUND): string => {
  if (typeof color !== 'string') return fallback
  const trimmed = color.trim()
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed)
  if (hexMatch) {
    const raw = hexMatch[1]
    if (raw.length === 3) {
      return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toLowerCase()
    }
    return `#${raw.slice(0, 6)}`.toLowerCase()
  }
  const rgbMatch = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(trimmed)
  if (rgbMatch) {
    const toByte = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0')
    return `#${toByte(rgbMatch[1]!)}${toByte(rgbMatch[2]!)}${toByte(rgbMatch[3]!)}`
  }
  return fallback
}

export const resolveEmbeddedViewBackgroundColor = (options: {
  frostedGlass?: boolean
  backgroundColor?: unknown
  theme?: string
  isDark?: boolean
}): string => {
  const fallback =
    typeof options.theme === 'string' && options.theme
      ? getThemeBackgroundColor(options.theme)
      : options.isDark
        ? DARK_FALLBACK_BACKGROUND
        : LIGHT_FALLBACK_BACKGROUND
  return toOpaqueHexColor(options.backgroundColor, fallback)
}

export interface DiagramThemeOptions {
  mermaidTheme: 'dark' | 'default'
  vegaTheme: 'dark' | 'latimes'
}

export const getDiagramThemes = (theme: unknown): DiagramThemeOptions => {
  return isDarkThemeId(theme)
    ? { mermaidTheme: 'dark', vegaTheme: 'dark' }
    : { mermaidTheme: 'default', vegaTheme: 'latimes' }
}
