# Exilium Switch

<div align="center">

<img src="build/icon.png" alt="Exilium Switch Icon" width="128" height="128" />

**Windows VPN Controller & Privacy Protection Client**  
*Built with Electron, React, TypeScript, Tailwind CSS, and sing-box Core*

[![Release](https://img.shields.io/badge/Release-v2.0.0-18181b.svg?style=flat-square)]()
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-27272a.svg?style=flat-square)]()
[![Core](https://img.shields.io/badge/Engine-sing--box%20v1.14.4-3f3f46.svg?style=flat-square)]()
[![License](https://img.shields.io/badge/License-MIT-52525b.svg?style=flat-square)]()

</div>

---

## Key Features

- **Защита («Дом»)**: автоматическая синхронизация часового пояса под регион профиля, отключение геолокации Windows, защита от утечек DNS и IPv6 с гарантированным восстановлением настроек при отключении или сбое.
- **Корпоративный режим («Офис»)**: доступ к локальной сети и корпоративным доменам напрямую без изменения системного часового пояса и адаптеров.
- **Проверка сервисов**: встроенный виджет на главном экране проверяет доступность YouTube, Gemini, ChatGPT, Discord и определяет реальную страну выхода сразу после подключения.
- **Диагностика устройства и авто-исправление**: комплексная проверка 12 параметров готовности Windows (права администратора, модули ядра, профиль, адаптер/DNS, системный прокси, синхронизация часов, часовой пояс, геолокация, конфликтующие процессы, брандмауэр, доступность сервера и тип сети) с безопасным исправлением проблем в один клик.
- **Безопасное переключение**: диалог подтверждения переподключения при смене режима или профиля во время активного VPN, чистые названия профилей и импорт по ссылкам `vless://` / `hysteria2://` или из `.json`.
- **Чистый журнал событий**: в интерфейсе отображаются только понятные события с фиксированным временем, а полный технический лог сессии сохраняется на диск с ротацией.
- **Совместимость с Zapret**: автоматическая пауза Zapret на время работы VPN и восстановление после отключения.
- **Проверка скорости и автообновление**: встроенный замер пинга/скорости, системные уведомления Windows с возможностью отключения в настройках, high-DPI меню трея и дифференциальные обновления.

---

## Getting Started

### Prerequisites

- **Node.js** >= 20.0.0
- **Windows 10 / 11** (64-bit)

### Development

```powershell
git clone https://github.com/nostro1337/Exilium-Switch.git
cd Exilium-Switch
npm install
npm run dev
```

### Verification & Builds

```powershell
# Run full test suite with coverage report
npm run test:coverage

# Type-check and compile Vite + Electron bundles
npx tsc --noEmit
npm run build

# Build unpacked DEV directory for local testing
npm run build:dev
```

---

## Tech Stack

- **Desktop Framework**: Electron 34 (`sandbox: true`, `contextIsolation: true`)
- **Frontend**: React 19, TypeScript, Tailwind CSS, Framer Motion, Lucide Icons
- **Core Proxy Engine**: sing-box v1.14.4 (`libcronet.dll`, Wintun)
- **Build & Test System**: Vite 6, Vitest 4, electron-builder

---

<div align="center">
<sub>Designed & Developed by <b>Nostro</b></sub>
</div>
