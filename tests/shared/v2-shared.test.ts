import { describe, it, expect } from 'vitest'
import {
  formatCountryName,
  formatProfileCompactName,
  formatProfileDisplay
} from '../../shared/profile-display'
import {
  detectRegionFromProfileName,
  formatTimezoneLabel,
  formatTimezoneShort,
  getExpectedZoneForProfile,
  getTimezoneOffsetMinutes
} from '../../shared/timezones'
import {
  CURATED_CHANGELOG,
  mergeReleaseHistory,
  normalizeReleaseBody
} from '../../src/lib/changelog'

describe('Shared v2.0.0 Modules (profile-display, timezones, changelog)', () => {
  it('formats server-style profile names cleanly without emojis or technical suffixes', () => {
    const serverStyle = formatProfileDisplay({
      name: '💻 ПК • Основной (Тотальная маскировка)',
      protocol: 'vless'
    })
    expect(serverStyle.title).toBe('Основной')
    expect(serverStyle.subtitle).toBe('Тотальная маскировка')
    expect(serverStyle.deviceTag).toBe('ПК')
    expect(serverStyle.protocolLabel).toBe('VLESS')

    const legacyDev = formatProfileDisplay({
      name: '🇳🇱 NL-Amsterdam-DEV-CONFIG_OFFICE',
      protocol: 'hysteria2'
    })
    expect(legacyDev.title).toBe('NL Amsterdam')
    expect(legacyDev.regionCode).toBe('NL')
    expect(legacyDev.regionLabel).toBe('Нидерланды')
    expect(legacyDev.protocolLabel).toBe('Hysteria2')

    const homeSuffix = formatProfileDisplay({ name: 'Exilium_Default_HOME' })
    expect(homeSuffix.title).toBe('Exilium Default')

    const numericStart = formatProfileDisplay({ name: '2026 Основной' })
    expect(numericStart.title).toBe('2026 Основной')

    expect(formatProfileCompactName('💻 ПК • Основной (Тотальная маскировка)')).toBe('Основной (Тотальная маскировка)')
    expect(formatProfileCompactName(undefined)).toBe('Профиль не выбран')
    expect(formatCountryName('nl')).toBe('Нидерланды')
    expect(formatCountryName('ZZ')).toBe('ZZ')
    expect(formatCountryName(null)).toBeNull()
  })

  it('detects regions accurately including Cyrillic/flags and never falsely maps office/aviabasa to RU (B4)', () => {
    expect(detectRegionFromProfileName('🇳🇱 Амстердам')).toBe('NL')
    expect(detectRegionFromProfileName('🇩🇪 Франкфурт Быстрый')).toBe('DE')
    expect(detectRegionFromProfileName('🇺🇸 США Нью-Йорк')).toBe('US')
    expect(detectRegionFromProfileName('🇫🇮 Хельсинки')).toBe('FI')
    expect(detectRegionFromProfileName('Офис Aviabasa Corporate')).toBeUndefined()
    expect(detectRegionFromProfileName('office-vpn-profile')).toBeUndefined()

    expect(getExpectedZoneForProfile('🇺🇸 Лос-Анджелес', 'W. Europe Standard Time')).toBe('Pacific Standard Time')
    expect(getExpectedZoneForProfile('US Dallas Fast', 'W. Europe Standard Time')).toBe('Central Standard Time')
    expect(getExpectedZoneForProfile('🇬🇧 Лондон', 'W. Europe Standard Time')).toBe('GMT Standard Time')
    expect(getExpectedZoneForProfile('🇯🇵 Токио', 'W. Europe Standard Time')).toBe('Tokyo Standard Time')

    expect(formatTimezoneLabel('Kaliningrad Standard Time')).toContain('Калининград')
    expect(formatTimezoneShort('W. Europe Standard Time')).toBe('Амстердам')
    expect(getTimezoneOffsetMinutes('Tomsk Standard Time')).toBe(420)
    expect(getTimezoneOffsetMinutes('W. Europe Standard Time')).toBe(60)
    expect(getTimezoneOffsetMinutes('Unknown Zone')).toBeNull()
  })

  it('normalizes GitHub release markdown cleanly and merges curated editorial history', () => {
    const noisyBody = `
      ## 🔥 Что нового
      - 🚀 Добавлен **Resident Shield** с \`fakeZone\`
      - [Подробнее](https://example.com) — исправлены *ошибки*
      ---
      Full Changelog: https://github.com/nostro1337/Exilium-Switch/compare/v1.6.4...v1.6.5
    `
    const normalized = normalizeReleaseBody(noisyBody)
    expect(normalized.some((l) => l.includes('🔥') || l.includes('🚀'))).toBe(false)
    expect(normalized.some((l) => l.includes('**') || l.includes('`'))).toBe(false)
    expect(normalized.some((l) => l.includes('Resident Shield'))).toBe(false)
    expect(normalized.some((l) => l.includes('Защита'))).toBe(true)
    expect(normalized.some((l) => l.includes('Full Changelog'))).toBe(false)

    const merged = mergeReleaseHistory([
      {
        version: '2.1.0',
        name: '🎉 Выпуск 2.1.0',
        date: '2027-01-10',
        body: '- ✨ Новая функция **ускорения**',
        url: 'https://github.com/example/2.1.0'
      },
      {
        version: '1.6.5',
        name: '🔥 Old noisy title',
        date: '2026-08-29',
        body: '- 🔥 Emoji spam',
        url: 'https://github.com/example/1.6.5'
      }
    ])

    // Newer future version appears first with cleaned title/items
    expect(merged[0].version).toBe('2.1.0')
    expect(merged[0].title).toBe('Выпуск 2.1.0')
    expect(merged[0].items[0]).toBe('Новая функция ускорения')

    // Curated historical version replaces noisy remote body with clean editorial copy
    const v165 = merged.find((r) => r.version === '1.6.5')
    expect(v165?.items).toEqual(CURATED_CHANGELOG.find((c) => c.version === '1.6.5')?.items)
  })
})
