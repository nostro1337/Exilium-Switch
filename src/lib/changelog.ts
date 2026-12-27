import type { ReleaseNoteItem } from '../../shared/types'

export interface EditorialRelease {
  version: string
  title: string
  date: string
  items: string[]
  url?: string
}

/**
 * Curated editorial release notes in clean Russian without emojis, markdown clutter, or technical jargon.
 */
export const CURATED_CHANGELOG: EditorialRelease[] = [
  {
    version: '2.0.6',
    title: 'Мгновенное подключение в режиме «Дом» и ускорение сетевой защиты',
    date: '2026-12-27',
    items: [
      'Ускорено включение и отключение режима «Дом» в 6–8 раз: управление DNS переведено на быстрый нативный netsh без 5-секундного перезапуска сетевой карты, при полном сохранении защиты от утечек DNS и IPv6.',
      'Смена часового пояса, управление геолокацией, защита DNS и пауза/возврат Zapret теперь выполняются параллельно.',
      'Добавлен фоновый прогрев списка сетевых адаптеров при запуске программы для быстрого первого подключения.'
    ]
  },
  {
    version: '2.0.5',
    title: 'Надёжность маршрутизации Hysteria 2, чистый журнал обновлений и выгрузка WinDivert',
    date: '2026-12-26',
    items: [
      'Исправлен порядок правил маршрутизации: прямой маршрут к адресу VPN-сервера теперь всегда идёт раньше блокировки QUIC, чтобы не перехватывать собственный UDP-трафик Hysteria 2.',
      'Очищена обработка ошибок проверки обновлений: ответы HTTP 404 и служебные HTTP-заголовки с cookie больше не засоряют журнал событий.',
      'Добавлена аккуратная выгрузка простаивающего драйвера WinDivert после приостановки Zapret на время активного VPN.'
    ]
  },
  {
    version: '2.0.4',
    title: 'Поддержка Port Hopping, адаптивный BBR и защита каскадных профилей',
    date: '2026-12-15',
    items: [
      'Добавлена поддержка прыжков по портам (Port Hopping) для протокола Hysteria 2 и переход на чистый адаптивный BBR без жёстких ограничений скорости при импорте ссылок.',
      'Исправлена миграция многоступенчатых каскадных профилей: сохраняются пользовательские маршруты и устранено дублирование правил торрент-трекеров.',
      'Обновлён стандартный SNI маскировки на www.mozilla.org при сохранении полной совместимости с существующими профилями.'
    ]
  },
  {
    version: '2.0.3',
    title: 'Нативный запуск Zapret без задержек и зависаний',
    date: '2026-12-13',
    items: [
      'Переведён запуск Zapret после отключения VPN на нативный Windows cmd.exe без PowerShell и Base64 — убраны 8-секундные зависания отключения и гарантирован стабильный старт winws2.exe.',
      'Ускорена проверка и остановка процессов Zapret за счёт однопроходного tasklist и параллельного завершения.',
      'Очищен пользовательский журнал событий: подробные ошибки сохраняются только в технический лог.'
    ]
  },
  {
    version: '2.0.2',
    title: 'Исправление автоматического возобновления Zapret',
    date: '2026-12-13',
    items: [
      'Исправлено возобновление Zapret после отключения VPN: устранён тихий сбой запуска PowerShell на Windows, из-за которого скрипт не стартовал.',
      'Добавлена реальная проверка запуска процесса Zapret (winws2.exe, winws.exe, goodbyedpi.exe или службы) перед отчётом об успехе в журнале.',
      'Улучшено определение запущенного скрипта Zapret по заголовку окна и сохранение выбранного пользователем пути в настройках.'
    ]
  },
  {
    version: '2.0.1',
    title: 'Исправление переключения режимов и списка профилей',
    date: '2026-12-13',
    items: [
      'Исправлена гонка обновления профилей при смене режима («Дом» ↔ «Офис»): каждый режим теперь всегда показывает строго свои профили.',
      'Исправлено поведение центральной кнопки при выключенном VPN: смена режима или профиля больше не включает анимацию и статус «Переключение...».'
    ]
  },
  {
    version: '2.0.0',
    title: 'Большое обновление интерфейса, диагностики и надёжности',
    date: '2026-12-13',
    items: [
      'Полностью переработан интерфейс в стиле Windows 11 Fluent Dark с поддержкой Mica, обновлённой центральной кнопкой и нижним доком навигации.',
      'Обновлён язык интерфейса: убраны технические сокращения, разделы переименованы в «Защита» и «Скорость».',
      'Добавлен виджет «Проверка сервисов» на главном экране для проверки YouTube, Gemini, ChatGPT, Discord и страны выхода.',
      'Диагностика переработана в «Диагностику устройства» с проверкой 12 параметров Windows и авто-исправлением проблем.',
      'Добавлено подтверждение переподключения при смене режима («Дом» / «Офис») или профиля при активном VPN.',
      'Улучшено отображение профилей и переосмыслен журнал событий: только понятные сообщения без технического спама.',
      'Добавлена полная поддержка Zapret 2.0.0 (winws2.exe и служба Windows), обновлены иконки, трей, уведомления, инсталлятор и зимний режим.'
    ]
  },
  {
    version: '1.6.5',
    title: 'Дизайн Fluent Dark и ускорение подключения',
    date: '2026-08-29',
    items: [
      'Новый интерфейс в стиле Windows 11 Fluent Dark с поддержкой полупрозрачного фона Mica.',
      'Ускорено переключение туннеля и усилена защита от сбоев сетевых настроек.',
      'Исправлена проверка новых версий в центре обновлений.'
    ]
  },
  {
    version: '1.6.4',
    title: 'Стабильность голосовой связи и миграция профилей',
    date: '2026-08-20',
    items: [
      'Улучшена работа голосовой связи в Discord и корпоративных программ при активном VPN.',
      'Добавлено автоматическое обновление устаревших файлов профилей.',
      'Усилено восстановление DNS и часового пояса после непредвиденного завершения работы.'
    ]
  },
  {
    version: '1.6.3',
    title: 'Поддержка Hysteria2 и проверка скорости',
    date: '2026-08-12',
    items: [
      'Добавлена поддержка ссылок Hysteria2 и дополнительных типов подключения.',
      'Улучшена совместимость с Zapret: автоматическая пауза при включении VPN и возврат после отключения.',
      'Добавлена проверка скорости соединения прямо на главном экране.'
    ]
  },
  {
    version: '1.6.2',
    title: 'Режимы «Дом» и «Офис»',
    date: '2026-08-03',
    items: [
      'Разделение профилей и сетевого поведения для домашней и корпоративной сети.',
      'Исправлен автозапуск вместе с Windows и интеграция с уведомлениями системы.'
    ]
  },
  {
    version: '1.6.1',
    title: 'Быстрый импорт профилей',
    date: '2026-07-24',
    items: [
      'Добавлено добавление профилей по ссылке из буфера обмена в один клик.',
      'Улучшена очистка кэша DNS при переключении соединения.'
    ]
  },
  {
    version: '1.6.0',
    title: 'Первый релиз Exilium Switch',
    date: '2026-07-15',
    items: [
      'Запуск VPN-клиента с защитой часового пояса, геолокации и DNS.',
      'Управление профилями, работа в системном трее и встроенное обновление.'
    ]
  }
]

const CURATED_BY_VERSION = new Map<string, EditorialRelease>(
  CURATED_CHANGELOG.map((entry) => [entry.version, entry])
)

/**
 * Cleans raw GitHub Release markdown into readable Russian prose lines:
 * removes emojis, markdown syntax (**bold**, `code`, ## headings, links), dividers, and boilerplate.
 */
export function normalizeReleaseBody(body: string): string[] {
  if (!body || !body.trim()) return []

  const rawLines = body.split(/\r?\n/)
  const cleaned: string[] = []

  for (const rawLine of rawLines) {
    let line = rawLine.trim()
    if (!line) continue
    // Skip markdown horizontal rules and pure HTML comments
    if (/^[-*_]{3,}$/.test(line) || /^<!--.*-->$/.test(line)) continue
    // Skip GitHub auto-generated full changelog comparison links
    if (/^full changelog:/i.test(line) || /^what'?s changed/i.test(line)) continue

    // Strip markdown heading and bullet prefixes
    line = line.replace(/^#{1,6}\s*/, '')
    line = line.replace(/^[-*•+]\s+/, '')
    line = line.replace(/^\d+\.\s+/, '')

    // Strip markdown links [label](url) -> label
    line = line.replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]+)\)/g, '$1')
    // Strip bold/italic/strikethrough/inline code backticks
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1')
    line = line.replace(/__([^_]+)__/g, '$1')
    line = line.replace(/\*([^*]+)\*/g, '$1')
    line = line.replace(/`([^`]+)`/g, '$1')
    line = line.replace(/~~([^~]+)~~/g, '$1')

    // Strip emojis & flag pictographs (NEVER \p{Emoji_Component}, which includes ASCII digits 0-9!)
    line = line.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu, '')

    // Replace legacy jargon in older release notes
    line = line.replace(/Resident\s+Shield/gi, 'Защита')
    line = line.replace(/\s{2,}/g, ' ').trim()
    line = line.replace(/^[:—–-]+\s*/, '').trim()

    if (line.length >= 4) {
      cleaned.push(line)
    }
  }

  return cleaned.slice(0, 12)
}

function normalizeVersionKey(version: string): string {
  return (version || '').trim().replace(/^v/i, '')
}

function compareVersionsDesc(a: string, b: string): number {
  const parse = (v: string) =>
    normalizeVersionKey(v)
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < 3; i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * Merges live GitHub Releases with curated editorial release notes:
 * - Curated versions (2.0.0 and 1.6.x) always render with clean editorial text.
 * - Any newer/unknown future GitHub release is automatically normalized cleanly.
 */
export function mergeReleaseHistory(remoteReleases: ReleaseNoteItem[]): EditorialRelease[] {
  const byVersion = new Map<string, EditorialRelease>()

  // Start with curated releases so offline / pre-publish history is always clean and complete
  for (const curated of CURATED_CHANGELOG) {
    byVersion.set(curated.version, curated)
  }

  for (const rel of remoteReleases) {
    const key = normalizeVersionKey(rel.version)
    if (!key) continue

    const curated = CURATED_BY_VERSION.get(key)
    if (curated) {
      byVersion.set(key, {
        ...curated,
        date: rel.date || curated.date,
        url: rel.url || curated.url
      })
    } else {
      const items = normalizeReleaseBody(rel.body)
      const cleanTitle = normalizeReleaseBody(rel.name || '')[0] || `Выпуск v${key}`
      byVersion.set(key, {
        version: key,
        title: cleanTitle,
        date: rel.date || '',
        items,
        url: rel.url
      })
    }
  }

  return Array.from(byVersion.values()).sort((a, b) => compareVersionsDesc(a.version, b.version))
}
