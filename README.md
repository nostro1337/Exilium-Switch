# Exilium Switch

<div align="center">

<img src="build/icon.png" alt="Exilium Switch Icon" width="108" height="108" />

**Личный сетевой pet-проект для Windows 10/11 и Ubuntu Linux VPS**  
*Управление туннелями `sing-box` (Wintun), Split-Tunneling для сетей Active Directory и диагностика рабочей станции*

[![Release](https://img.shields.io/badge/Release-v2.0.4-27272a.svg?style=flat-square)](https://github.com/nostro1337/Exilium-Switch/releases/latest)
[![Platform](https://img.shields.io/badge/OS-Windows%2010%20%7C%2011-18181b.svg?style=flat-square)]()
[![Server](https://img.shields.io/badge/VPS-Ubuntu%20Linux%20%7C%20Xray%20%7C%20Nginx-3f3f46.svg?style=flat-square)]()
[![License](https://img.shields.io/badge/License-MIT-52525b.svg?style=flat-square)](LICENSE)

</div>

---

## О проекте и моей роли

Я системный администратор — изучаю сети, Linux/Windows-инфраструктуру и стараюсь разбираться в том, как всё работает «под капотом» на практике. **Exilium Switch** — мой личный проект, который появился из желания поднять собственный сервер на Ubuntu VPS и сделать для себя удобный клиент под Windows без типичных бытовых проблем (отваливающегося офисного Active Directory, «залипшего» DNS после перезагрузки и ручного ковыряния в конфигах).

> **Честно про разделение ролей:** я не программист и не претендую на роль разработчика. Код десктопного клиента и интерфейс (Electron / React / TypeScript) собраны с помощью ИИ-ассистентов по моим техническим заданиям и результатам тестов.
>
> **Моя часть в проекте** — серверная инфраструктура (Ubuntu VPS), понимание сетевой логики и маршрутизации, постановка системных требований под Windows и Active Directory, разбор реальных сетевых сбоев и тестирование на живых машинах.

---

## Как выглядит клиент

| Режим «Дом» (полный туннель) | Режим «Офис» (AD / ЛВС напрямую) | Диагностика рабочей станции |
| :---: | :---: | :---: |
| <img src="assets/screenshots/app-home.png" alt="Exilium Switch — Режим Дом" width="260" /> | <img src="assets/screenshots/app-office.png" alt="Exilium Switch — Режим Офис" width="260" /> | <img src="assets/screenshots/app-diagnostics.png" alt="Exilium Switch — Диагностика" width="260" /> |

---

## Схема работы

```mermaid
flowchart LR
    subgraph WIN["Рабочая станция Windows 10/11"]
        APP["Exilium Switch<br/>(PowerShell / WMI / Диагностика)"]
        TUN["Виртуальный адаптер Wintun<br/>(sing-box + Split-DNS)"]
        APP --> TUN
    end

    subgraph LAN["Локальная сеть / Active Directory"]
        AD["Контроллер домена AD,<br/>корпоративный DNS, SMB-шары"]
    end

    subgraph VPS["Собственный сервер (Ubuntu Linux VPS)"]
        NGX["Nginx Reverse Proxy<br/>(TLS + X-Forwarded-For)"]
        IPT["iptables NAT<br/>(UDP Port Hopping)"]
        XRAY["Xray-core / 3X-UI<br/>(VLESS REALITY / WS-TLS / Hysteria 2)"]
        NGX --> XRAY
        IPT --> XRAY
    end

    TUN -- "RFC1918 + локальные суффиксы<br/>(напрямую)" --> AD
    TUN -- "TCP :443 (REALITY)" --> XRAY
    TUN -- "TCP :2096 (WS-TLS)" --> NGX
    TUN -- "UDP Port Hopping" --> IPT
```

---

## Что было настроено и изучено на практике

### 1. Серверная часть (Ubuntu Linux VPS)
- **Сетевой стек ядра (`sysctl`):** включены `BBR + FQ`, `tcp_mtu_probing`, увеличены очереди соединений и лимиты файловых дескрипторов (`NOFILE`), отключён `MPTCP`.
- **Протоколы и маршрутизация на сервере:**
  - `VLESS REALITY` на `TCP :443` — основной канал;
  - `Hysteria 2` на отдельном `UDP :8443` + `iptables` NAT `REDIRECT` (Port Hopping) без пересечения с TCP `:443`;
  - резервный канал `VLESS WebSocket + TLS` за `nginx` reverse proxy с передачей `X-Forwarded-For` и статичной веб-страницей.
- **Сертификаты и сервисы (`systemd`):** автоматический выпуск и продление IP-сертификата Let's Encrypt через `acme.sh` с бесшовным обновлением конфигурации (`SIGHUP` + `SIGUSR1` + `nginx reload`) без разрыва активных подключений.
- **Базовая защита и обслуживание:** вход по SSH переведён на ключи Ed25519 (парольная авторизация отключена), настроен `Fail2ban`, ограничены размеры логов `journald`, включены автоматические обновления безопасности (`unattended-upgrades`).

### 2. Клиентская сторона (Windows 10/11 и сети Active Directory)
- **Режим «Офис» (Split-Tunneling):** корпоративные подсети (`ip_is_private`), внутренние домены и локальный DNS домена Active Directory идут напрямую в ЛВС — без потери доступа к контроллерам домена, сетевым дискам (SMB) и без изменения системного часового пояса.
- **Режим «Дом»:** маршрутизация через `Wintun` (`sing-box`), изоляция утечек DNS и IPv6, временная подмена часового пояса под регион подключения и остановка службы геолокации Windows (`lfsvc`) с автоматическим возвратом исходных настроек при отключении.
- **Защита от «сломанной сети» после сбоев (Failsafe):** при запуске утилита проверяет и сбрасывает зависший локальный DNS (`127.0.0.1`), очищает кэш (`ipconfig /flushdns`), возвращает IPv6 и сохранённый часовой пояс, если ПК выключился аварийно.
- **Диагностика рабочей станции (12 проверок + Auto-Fix):** через PowerShell и WMI проверяются права администратора, состояние сетевого адаптера и DNS, сторонний системный прокси Windows, служба времени `W32Time`, правила Windows Firewall, конфликтующие VPN-процессы и тип сети (домен AD / домашняя сеть).
- **Проверка работы туннеля и совместимость:** встроенная проверка доступности сервисов, замер задержки и скорости, импорт профилей `vless://` / `hysteria2://`, аккуратное сосуществование с Zapret (`winws2.exe`).

### 3. Реальные сетевые кейсы, которые пришлось разобрать
- **Работа в доменной сети AD:** настройка Real-IP Split-DNS вместо FakeIP, чтобы не ломались локальные ресурсы, доменная авторизация и голосовые UDP-сессии.
- **Продление сертификата без простоя:** разбор ошибки `TLS_CERT` на мобильном клиенте — выяснилось, что `systemd reload` перезагружал только ядро Xray (`SIGUSR1`), но не обновлял сертификат на порту подписок без `SIGHUP`.
- **Конфликт протоколов и корпоративный DPI:** разнесение TCP/UDP-сервисов по разным портам и добавление резервного транспорта WS-TLS через `nginx`.
- **Чистый откат сетевых настроек Windows:** сохранение исходной конфигурации DHCP/статического DNS каждого физического адаптера перед подключением и гарантированный возврат при выключении или сбое.

---

## Вспомогательные скрипты

В папке [`scripts/`](scripts/) лежат утилиты, которые использовались для диагностики и обслуживания (без каких-либо реальных адресов и ключей):
- [`Audit-WorkEnvironment.ps1`](scripts/Audit-WorkEnvironment.ps1) — read-only PowerShell-скрипт для аудита рабочей станции Windows (домен AD, DNS-суффиксы, маршруты, прокси, сертификаты, доступность портов).
- [`setup-new-vps.py`](scripts/setup-new-vps.py) — шаблон первичной настройки сетевых параметров Linux VPS (`sysctl`, `NOFILE`, `timesyncd`, `Fail2ban`, `journald`).

---

## Установка (Windows 10/11)

Готовые сборки (установщик и portable-версия) доступны в разделе [Releases](https://github.com/nostro1337/Exilium-Switch/releases).

---

<div align="center">
<sub>Exilium Switch · <a href="https://github.com/nostro1337">Nostro</a> · <a href="CHANGELOG.md">История изменений</a></sub>
</div>
