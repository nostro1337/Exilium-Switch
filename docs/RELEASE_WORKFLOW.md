# Регламент релиза и обновления Exilium Switch

> Данный документ является пошаговой инструкцией для AI-агентов и разработчиков при выпуске новых версий приложения **Exilium Switch**.

---

## 1. Архитектура и структура версионирования

### Ветвление в Git
* **`dev`** — основная рабочая ветка для разработки, исправлений и тестирования. Все изменения сначала коммитятся сюда.
* **`main`** — релизная ветка. Код попадает сюда **только** через merge из `dev` при выпуске стабильной версии.
* **Теги (`vX.X.X`)** — выставляются на коммит в ветке `main` и инициируют публикацию релиза.

### Ключевые компоненты механизма обновлений
1. **`electron-updater`**: модуль внутри клиента, проверяющий GitHub Releases после запуска и по расписанию (раз в 30 минут).
2. **`latest.yml`**: манифест с хешами sha512 и версией для проверки обновлений.
3. **`.blockmap`**: файл дифференциального обновления для загрузки только изменившихся блоков.
4. **Хук `afterPack` ([`scripts/after-pack.cjs`](../scripts/after-pack.cjs))**:
   * Копирует `app-update.yml`, `icon.ico` и `icon.png` в `resources/` для runtime-доступа.
   * Патчит `Exilium Switch.exe` через `rcedit-x64.exe` (новая Fluent-иконка, манифест `requireAdministrator`, метаданные версии).
5. **История изменений и динамическая версия UI**:
   * Источник правды — [`CHANGELOG.md`](../CHANGELOG.md) и кураторский каталог [`src/lib/changelog.ts`](../src/lib/changelog.ts).
   * В окне обновлений ([`UpdateDialog.tsx`](../src/components/dialogs/UpdateDialog.tsx)) версия загружается через `window.electronAPI.getAppVersion()`, а пометка `Текущая` выставляется автоматически.

---

## 2. Пошаговый регламент выпуска версии

### Шаг 1. Контроль качества и покрытие тестами (Quality Gate)
```powershell
npx tsc --noEmit
npm run test:coverage
npm run build
```
* **Требование:** 100% тестов пройдены, покрытие строк (`% Lines`) **>= 80%** (целевой уровень >= 85%), 0 ошибок компиляции.

### Шаг 2. Поднятие версии (SemVer)
1. Обновить `"version"` в [`package.json`](../package.json) и [`package-lock.json`](../package-lock.json).
2. Добавить новую запись в [`CHANGELOG.md`](../CHANGELOG.md) и [`src/lib/changelog.ts`](../src/lib/changelog.ts) (чистым редакторским стилем без эмодзи и технического жаргона).
3. Обновить fallback-версию в [`scripts/after-pack.cjs`](../scripts/after-pack.cjs), [`electron/core/tray-manager.ts`](../electron/core/tray-manager.ts), [`electron/services/log.service.ts`](../electron/services/log.service.ts) и [`src/hooks/useUpdater.ts`](../src/hooks/useUpdater.ts).
4. При изменении иконки перегенерировать NSIS-баннеры через `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-nsis-assets.ps1`.

### Шаг 3. Фиксация в Git (только по команде пользователя)
```powershell
git add .
git commit -m "release: v2.0.0 [skip ci]"
git push origin dev
git checkout main
git merge dev -m "release: v2.0.0 [skip ci]"
git push origin main
git tag -a v2.0.0 -m "Release v2.0.0"
git push origin v2.0.0
git checkout dev
```

### Шаг 4. Локальная сборка и публикация на GitHub
```powershell
npm run release
```
Скрипт [`scripts/publish_release.py`](../scripts/publish_release.py) автоматически:
1. Извлекает токен GitHub из Windows Credential Manager.
2. Собирает приложение (`npm run build`) и пакеты NSIS + Portable.
3. Загружает артефакты в GitHub Releases и подставляет описание текущей версии напрямую из [`CHANGELOG.md`](../CHANGELOG.md).

---

## 3. Критически важные технические нюансы

| Нюанс / Настройка | Причина |
| :--- | :--- |
| **`requestedExecutionLevel: requireAdministrator`** | Необходим для создания Wintun-интерфейса, управления DNS, геолокацией и часовым поясом. |
| **`signAndEditExecutable: false`** в [`electron-builder.yml`](../electron-builder.yml) | Обходит ошибку распаковки darwin-симлинков `winCodeSign` в Windows. Патчинг `.exe` выполняется в `scripts/after-pack.cjs`. |
| **Multi-DPI PNG в трее (`16×16 @1x` + `32×32 @2x`)** | Избегает размытия на 125–200% DPI и бага альфа-канала Windows при передаче `.ico` в `Shell_NotifyIconW`. |
| **NSIS `customInit` завершает `sing-box.exe`** | Предотвращает блокировку файлов в процессе обновления и удаления приложения. |
| **Автоопределение часового пояса при первом запуске** | В v2.0.0 реальный часовой пояс Windows определяется автоматически до первого сохранения `settings.json`, чтобы приложение корректно работало в любом регионе. |
| **Real-IP Split DNS вместо FakeIP** | Сохраняет работу голосовой связи Discord WebRTC и локальных корпоративных систем. |
