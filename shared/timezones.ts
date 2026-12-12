export interface WindowsTimezoneOption {
  id: string
  label: string
  offset: string
  offsetMinutes: number
  region: string
}

export const WINDOWS_TIMEZONES: WindowsTimezoneOption[] = [
  // Россия и СНГ
  { id: 'Kaliningrad Standard Time', label: 'Калининград', offset: 'UTC+02:00', offsetMinutes: 120, region: 'RU' },
  { id: 'Russian Standard Time', label: 'Москва / Санкт-Петербург', offset: 'UTC+03:00', offsetMinutes: 180, region: 'RU' },
  { id: 'Belarus Standard Time', label: 'Минск', offset: 'UTC+03:00', offsetMinutes: 180, region: 'BY' },
  { id: 'Russia Time Zone 3', label: 'Самара / Ижевск', offset: 'UTC+04:00', offsetMinutes: 240, region: 'RU' },
  { id: 'Saratov Standard Time', label: 'Саратов / Астрахань', offset: 'UTC+04:00', offsetMinutes: 240, region: 'RU' },
  { id: 'Georgian Standard Time', label: 'Тбилиси', offset: 'UTC+04:00', offsetMinutes: 240, region: 'GE' },
  { id: 'Caucasus Standard Time', label: 'Ереван', offset: 'UTC+04:00', offsetMinutes: 240, region: 'AM' },
  { id: 'Ekaterinburg Standard Time', label: 'Екатеринбург / Челябинск', offset: 'UTC+05:00', offsetMinutes: 300, region: 'RU' },
  { id: 'West Asia Standard Time', label: 'Алматы / Астана / Ташкент', offset: 'UTC+05:00', offsetMinutes: 300, region: 'KZ' },
  { id: 'Omsk Standard Time', label: 'Омск', offset: 'UTC+06:00', offsetMinutes: 360, region: 'RU' },
  { id: 'Tomsk Standard Time', label: 'Томск', offset: 'UTC+07:00', offsetMinutes: 420, region: 'RU' },
  { id: 'N. Central Asia Standard Time', label: 'Новосибирск', offset: 'UTC+07:00', offsetMinutes: 420, region: 'RU' },
  { id: 'Altai Standard Time', label: 'Барнаул / Горно-Алтайск', offset: 'UTC+07:00', offsetMinutes: 420, region: 'RU' },
  { id: 'North Asia Standard Time', label: 'Красноярск / Кемерово', offset: 'UTC+07:00', offsetMinutes: 420, region: 'RU' },
  { id: 'North Asia East Standard Time', label: 'Иркутск', offset: 'UTC+08:00', offsetMinutes: 480, region: 'RU' },
  { id: 'Yakutsk Standard Time', label: 'Якутск / Чита', offset: 'UTC+09:00', offsetMinutes: 540, region: 'RU' },
  { id: 'Vladivostok Standard Time', label: 'Владивосток / Хабаровск', offset: 'UTC+10:00', offsetMinutes: 600, region: 'RU' },
  { id: 'Magadan Standard Time', label: 'Магадан / Сахалин', offset: 'UTC+11:00', offsetMinutes: 660, region: 'RU' },
  { id: 'Russia Time Zone 11', label: 'Петропавловск-Камчатский', offset: 'UTC+12:00', offsetMinutes: 720, region: 'RU' },

  // Европа
  { id: 'W. Europe Standard Time', label: 'Амстердам / Берлин / Стокгольм', offset: 'UTC+01:00', offsetMinutes: 60, region: 'EU' },
  { id: 'Central Europe Standard Time', label: 'Прага / Будапешт / Белград', offset: 'UTC+01:00', offsetMinutes: 60, region: 'EU' },
  { id: 'Central European Standard Time', label: 'Варшава / Загреб', offset: 'UTC+01:00', offsetMinutes: 60, region: 'EU' },
  { id: 'Romance Standard Time', label: 'Париж / Брюссель / Мадрид', offset: 'UTC+01:00', offsetMinutes: 60, region: 'EU' },
  { id: 'FLE Standard Time', label: 'Хельсинки / Рига / Таллин', offset: 'UTC+02:00', offsetMinutes: 120, region: 'EU' },
  { id: 'GMT Standard Time', label: 'Лондон / Дублин', offset: 'UTC+00:00', offsetMinutes: 0, region: 'UK' },
  { id: 'Turkey Standard Time', label: 'Стамбул', offset: 'UTC+03:00', offsetMinutes: 180, region: 'TR' },

  // Америка и Азия
  { id: 'Eastern Standard Time', label: 'Нью-Йорк / Майами (США, восток)', offset: 'UTC-05:00', offsetMinutes: -300, region: 'US' },
  { id: 'Central Standard Time', label: 'Чикаго / Даллас (США, центр)', offset: 'UTC-06:00', offsetMinutes: -360, region: 'US' },
  { id: 'Pacific Standard Time', label: 'Лос-Анджелес / Сиэтл (США, запад)', offset: 'UTC-08:00', offsetMinutes: -480, region: 'US' },
  { id: 'Tokyo Standard Time', label: 'Токио / Осака', offset: 'UTC+09:00', offsetMinutes: 540, region: 'JP' },
  { id: 'Singapore Standard Time', label: 'Сингапур', offset: 'UTC+08:00', offsetMinutes: 480, region: 'SG' },
  { id: 'UTC', label: 'Координированное время (UTC)', offset: 'UTC+00:00', offsetMinutes: 0, region: 'UTC' }
]

export function formatTimezoneLabel(tzId: string | undefined): string {
  if (!tzId) return 'Не задан'
  const match = WINDOWS_TIMEZONES.find((z) => z.id.toLowerCase() === tzId.toLowerCase())
  return match ? `${match.label} (${match.offset})` : tzId
}

export function formatTimezoneShort(tzId: string | undefined): string {
  if (!tzId) return '—'
  const match = WINDOWS_TIMEZONES.find((z) => z.id.toLowerCase() === tzId.toLowerCase())
  if (match) {
    return match.label.split(' / ')[0]
  }
  return tzId.replace(/\s*Standard Time$/i, '')
}

export function formatTimezoneCompact(tzId: string | undefined): string {
  if (!tzId) return 'Не задан'
  const match = WINDOWS_TIMEZONES.find((z) => z.id.toLowerCase() === tzId.toLowerCase())
  if (match) {
    return `${match.label.split(' / ')[0]} (${match.offset})`
  }
  return tzId.replace(/\s*Standard Time$/i, '')
}

export function getTimezoneOffsetMinutes(tzId: string | undefined): number | null {
  if (!tzId) return null
  const match = WINDOWS_TIMEZONES.find((z) => z.id.toLowerCase() === tzId.toLowerCase())
  return match ? match.offsetMinutes : null
}

const FLAG_REGION_MAP: Array<[string, string]> = [
  ['🇳🇱', 'NL'],
  ['🇩🇪', 'DE'],
  ['🇺🇸', 'US'],
  ['🇬🇧', 'UK'],
  ['🇫🇮', 'FI'],
  ['🇫🇷', 'FR'],
  ['🇯🇵', 'JP'],
  ['🇸🇬', 'SG'],
  ['🇹🇷', 'TR'],
  ['🇸🇪', 'SE'],
  ['🇵🇱', 'PL'],
  ['🇨🇿', 'CZ'],
  ['🇨🇭', 'CH'],
  ['🇦🇹', 'AT'],
  ['🇰🇿', 'KZ'],
  ['🇪🇪', 'EE'],
  ['🇱🇻', 'LV'],
  ['🇱🇹', 'LT'],
  ['🇨🇦', 'CA'],
  ['🇷🇺', 'RU']
]

/**
 * Detects ISO-like region code from a profile name (supports Latin, Cyrillic, and flag emojis).
 * Intentionally does NOT map office/corporate tags (e.g. "office", "aviabasa") to RU.
 */
export function detectRegionFromProfileName(profileName: string | undefined): string | undefined {
  if (!profileName) return undefined

  for (const [flag, code] of FLAG_REGION_MAP) {
    if (profileName.includes(flag)) return code
  }

  const lower = profileName.toLowerCase()

  if (/(^|[^a-zа-яё])(nl|netherlands|amsterdam|ams|нидерланд\w*|голланди\w*|амстердам\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'NL'
  }
  if (/(^|[^a-zа-яё])(de|germany|frankfurt|fra|berlin|германи\w*|франкфурт\w*|берлин\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'DE'
  }
  if (/(^|[^a-zа-яё])(usa|us|united states|new york|nyc|dallas|miami|chicago|ashburn|los angeles|seattle|san jose|silicon|california|сша|америк\w*|нью-йорк\w*|майами|чикаго|лос-анджелес\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'US'
  }
  if (/(^|[^a-zа-яё])(uk|gb|britain|england|london|великобритани\w*|англи\w*|лондон\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'UK'
  }
  if (/(^|[^a-zа-яё])(fi|finland|helsinki|финлянди\w*|хельсинки)([^a-zа-яё]|$)/i.test(lower)) {
    return 'FI'
  }
  if (/(^|[^a-zа-яё])(fr|france|paris|франци\w*|париж\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'FR'
  }
  if (/(^|[^a-zа-яё])(jp|japan|tokyo|osaka|япони\w*|токио|осак\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'JP'
  }
  if (/(^|[^a-zа-яё])(sg|singapore|сингапур\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'SG'
  }
  if (/(^|[^a-zа-яё])(tr|turkey|istanbul|турци\w*|стамбул\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'TR'
  }
  if (/(^|[^a-zа-яё])(se|sweden|stockholm|швеци\w*|стокгольм\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'SE'
  }
  if (/(^|[^a-zа-яё])(pl|poland|warsaw|польш\w*|варшав\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'PL'
  }
  if (/(^|[^a-zа-яё])(cz|czech|prague|чехи\w*|праг\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'CZ'
  }
  if (/(^|[^a-zа-яё])(ch|switzerland|zurich|швейцари\w*|цюрих\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'CH'
  }
  if (/(^|[^a-zа-яё])(ru|russia|moscow|spb|росси\w*|москв\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'RU'
  }

  return undefined
}

export function getExpectedZoneForProfile(profileName: string | undefined, defaultFakeZone: string): string {
  const lower = (profileName || '').toLowerCase()

  if (/(^|[^a-zа-яё])(los angeles|seattle|san jose|silicon|california|лос-анджелес\w*|сиэтл\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'Pacific Standard Time'
  }
  if (/(^|[^a-zа-яё])(chicago|dallas|чикаго|даллас\w*)([^a-zа-яё]|$)/i.test(lower)) {
    return 'Central Standard Time'
  }

  const region = detectRegionFromProfileName(profileName)
  switch (region) {
    case 'US':
      return 'Eastern Standard Time'
    case 'UK':
      return 'GMT Standard Time'
    case 'FI':
      return 'FLE Standard Time'
    case 'FR':
      return 'Romance Standard Time'
    case 'JP':
      return 'Tokyo Standard Time'
    case 'SG':
      return 'Singapore Standard Time'
    case 'TR':
      return 'Turkey Standard Time'
    case 'PL':
      return 'Central European Standard Time'
    case 'CZ':
      return 'Central Europe Standard Time'
    case 'NL':
    case 'DE':
    case 'SE':
    case 'CH':
    case 'AT':
      return 'W. Europe Standard Time'
    default:
      return defaultFakeZone || 'W. Europe Standard Time'
  }
}
