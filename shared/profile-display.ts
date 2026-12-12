import { detectRegionFromProfileName } from './timezones'

export interface ProfileDisplayInfo {
  title: string
  subtitle?: string
  deviceTag?: string
  regionCode?: string
  regionLabel?: string
  protocolLabel?: string
}

export const COUNTRY_NAMES_RU: Record<string, string> = {
  NL: 'Нидерланды',
  DE: 'Германия',
  US: 'США',
  UK: 'Великобритания',
  GB: 'Великобритания',
  FI: 'Финляндия',
  FR: 'Франция',
  JP: 'Япония',
  SG: 'Сингапур',
  TR: 'Турция',
  SE: 'Швеция',
  PL: 'Польша',
  CZ: 'Чехия',
  CH: 'Швейцария',
  AT: 'Австрия',
  CA: 'Канада',
  KZ: 'Казахстан',
  BY: 'Беларусь',
  GE: 'Грузия',
  AM: 'Армения',
  EE: 'Эстония',
  LV: 'Латвия',
  LT: 'Литва',
  HK: 'Гонконг',
  RU: 'Россия',
  UA: 'Украина',
  IT: 'Италия',
  ES: 'Испания',
  NO: 'Норвегия',
  DK: 'Дания',
  IE: 'Ирландия',
  BE: 'Бельгия',
  RO: 'Румыния',
  BG: 'Болгария',
  AU: 'Австралия',
  KR: 'Южная Корея'
}

export function formatCountryName(code: string | null | undefined): string | null {
  if (!code) return null
  const upper = code.trim().toUpperCase()
  return COUNTRY_NAMES_RU[upper] || upper
}

/**
 * Strips leading decorative emojis/symbols (device icons, flags, bullets, variation selectors).
 */
function stripLeadingEmojis(input: string): string {
  return input
    .replace(/^[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\s•·|—–-]+/gu, '')
    .trim()
}

/**
 * Strips ugly technical suffixes appended by legacy importers or dev configs.
 */
function stripTechnicalSuffixes(input: string): string {
  return input
    .replace(/([_-]?(DEV|TEST)[_-]?CONFIG)?([_-](HOME|OFFICE))+$/gi, '')
    .replace(/[_-]?(DEV|TEST)[_-]?CONFIG$/gi, '')
    .replace(/\.(json|conf|txt)$/i, '')
    .trim()
}

/**
 * Formats raw profile names (including server-formatted names like
 * "💻 ПК • Основной (Тотальная маскировка)" or legacy "NL-Amsterdam_HOME")
 * into clean, user-friendly display fields.
 */
export function formatProfileDisplay(profile: {
  name: string
  protocol?: string
  serverHost?: string
  regionHint?: string
}): ProfileDisplayInfo {
  const rawName = (profile.name || '').trim()
  const detectedRegion =
    (profile.regionHint && profile.regionHint.toUpperCase()) ||
    detectRegionFromProfileName(rawName)

  let cleaned = stripTechnicalSuffixes(stripLeadingEmojis(rawName))
  let deviceTag: string | undefined
  let subtitle: string | undefined

  // Pattern 1: "ПК • Основной (Тотальная маскировка)" or "Телефон | Игровой"
  const bulletMatch = cleaned.match(/^([^•|]{2,18})\s*[•|]\s*(.+)$/)
  if (bulletMatch) {
    const candidateTag = bulletMatch[1].trim()
    const rest = bulletMatch[2].trim()
    if (/^(пк|pc|ноутбук|телефон|смартфон|роутер|сервер|android|ios|windows|macos|desktop|mobile)$/i.test(candidateTag)) {
      deviceTag = candidateTag
      cleaned = rest
    }
  }

  // Pattern 2: Trailing parenthetical description "(Тотальная маскировка)"
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^()]{2,64})\)\s*$/)
  if (parenMatch) {
    cleaned = parenMatch[1].trim()
    subtitle = parenMatch[2].trim()
  }

  // Replace raw underscores/repeated dashes with neat spaces for legacy machine names
  if (!cleaned.includes(' ') && /[_-]/.test(cleaned)) {
    cleaned = cleaned.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  }

  const title = cleaned || rawName || 'Без названия'

  let protocolLabel: string | undefined
  if (profile.protocol === 'vless') protocolLabel = 'VLESS'
  else if (profile.protocol === 'hysteria2') protocolLabel = 'Hysteria2'
  else if (profile.protocol === 'custom') protocolLabel = 'Конфиг'

  return {
    title,
    subtitle,
    deviceTag,
    regionCode: detectedRegion,
    regionLabel: detectedRegion ? (formatCountryName(detectedRegion) ?? undefined) : undefined,
    protocolLabel
  }
}

/**
 * Compact one-line name for tray menus, status bars, and confirmation dialogs.
 */
export function formatProfileCompactName(name: string | undefined): string {
  if (!name) return 'Профиль не выбран'
  const info = formatProfileDisplay({ name })
  return info.subtitle ? `${info.title} (${info.subtitle})` : info.title
}
