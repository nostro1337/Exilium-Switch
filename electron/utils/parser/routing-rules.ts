export const DEFAULT_REALITY_SNI = 'www.mozilla.org'
export const DEFAULT_UTLS_FINGERPRINT = 'firefox'

export const TELEGRAM_IP_CIDRS = [
  '149.154.160.0/20',
  '91.108.4.0/22',
  '91.108.8.0/22',
  '91.108.12.0/22',
  '91.108.16.0/22',
  '91.108.20.0/22',
  '91.108.56.0/22',
  '91.105.192.0/23',
  '185.76.151.0/24'
]

export const RUSSIAN_AND_CIS_DOMAINS = [
  // Top-Level Domains
  'ru', 'xn--p1ai', 'su', 'kz', 'by',
  // Work & Remote Tools
  'bitrix24.kz', 'bitrix24.ru', 'bitrix24.net', 'bitrix24.com', '1c-bitrix.ru',
  'helpdeskeddy.com', 'helpdeskeddy.ru',
  'rmansys.ru', 'rmansys.com', 'tektonit.ru', 'tektonit.com',
  'anydesk.com',
  '1c.ru', 'moysklad.ru', 'kontur.ru', 'diadoc.ru', 'sbis.ru', 'taxcom.ru',
  // Popular Russian Services & Marketplaces
  '2ip.ru', '2ip.io', 'ozon.ru', '2gis.ru', 'wildberries.ru', 'wb.ru',
  'avito.ru', 'kinopoisk.ru', 'yandex.ru', 'ya.ru', 'yandex.net',
  'vk.com', 'vk.ru', 'mail.ru', 'dzen.ru', 'gosuslugi.ru',
  // Banks
  'sberbank.ru', 'sber.ru', 'tbank.ru', 'tinkoff.ru', 'alfabank.ru', 'vtb.ru'
]

export const DISCORD_DOMAINS = [
  'discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net',
  'discord.media', 'discordcdn.com', 'discordstatus.com', 'discord.co',
  'discord.dev', 'discordapp.io', 'discord.gift'
]

export const STREAMING_AND_AI_DOMAINS = [
  // Google Core, Identity, Auth & CDN (Crucial for IDE / OAuth / Gemini login)
  'google.com', 'google.co', 'google.net', 'google.org', 'google.dev', 'google.io',
  'accounts.google.com', 'myaccount.google.com', 'oauth2.googleapis.com',
  // Google APIs, Cloud & IDE Backends
  'googleapis.com', 'gstatic.com', 'googleusercontent.com', 'googlevideo.com', '1e100.net',
  'cloud.google.com', 'cloudresourcemanager.googleapis.com',
  'cloudaicompanion.googleapis.com', 'generativelanguage.googleapis.com',
  'aiplatform.googleapis.com', 'developerconnect.googleapis.com',
  'firebase.googleapis.com', 'firebaseio.com',
  // Gemini, MakerSuite, AI Studio & Developer Tools
  'gemini.google.com', 'ai.google.dev', 'aistudio.google.com',
  'alkalimakersuite-pa.clients6.google.com',
  // YouTube
  'youtube.com', 'youtu.be', 'ytimg.com', 'yt.be',
  'youtubei.googleapis.com', 'youtube-nocookie.com', 'ggpht.com',
  // Google Video / Tools / Extension CDN
  'gvt1.com', 'gvt2.com', 'gvt3.com',
  // Modern AI & Dev Ecosystem
  'openai.com', 'anthropic.com', 'claude.ai', 'groq.com', 'huggingface.co',
  'deepseek.com', 'mistral.ai', 'cohere.com', 'cursor.sh', 'cursor.com', 'codeium.com'
]

export const TORRENT_TRACKER_DOMAINS = [
  // Rutracker & mirrors
  'rutracker.org', 'rutracker.net', 'rutracker.cc', 'rutracker.nl', 'rutracker.ru', 't-ru.org', 'rutracker.wiki',
  // NNM-Club & mirrors
  'nnmclub.to', 'nnmclub.ro', 'nnmclub.ru', 'nnm-club.me', 'nnm-club.name', 'nnm-club.ws', 'nnm-club.lib', 'nnm-club.ru',
  // Rutor & mirrors
  'rutor.info', 'rutor.is', 'rutor.org', 'openrutor.org', 'openrutor.is', 'free-rutor.org',
  // Pornolab & mirrors
  'pornolab.net', 'pornolab.cc',
  // Kinozal & Cinema trackers
  'kinozal.tv', 'kinozal.guru', 'kinozal.me', 'lostfilm.tv', 'lostfilm.run', 'lostfilm.today', 'baibako.tv', 'anilibria.tv', 'animelayer.ru',
  // Other popular CIS trackers
  'rustorka.com', 'megapeer.vip', 'megapeer.org', 'tapochek.net', 'seedoff.net', 'seedoff.tv', 'torlook.info', 'riper.am', 'underverse.biz', 'underverse.su',
  // Public trackers & announcers
  'opentrackr.org', 'openbittorrent.com', 'torrent.eu.org', 'open.stealth.si', 'stealth.si',
  'explodie.org', 'dler.org', 'leechers-paradise.org', 'zerobytes.xyz', 'tamersunion.org',
  'demonii.com', 'desync.com', 'coppersurfer.tk', 'cyberia.is', 'moeking.me', 'harry.lu',
  'bittorrent.am', 'armun.pw', 'dump.cl', 'filemail.com', 'therarbg.com', 'torrent.ubuntu.com'
]

export const TORRENT_PROCESSES = [
  // qBittorrent
  'qbittorrent.exe',
  'qBittorrent.exe',
  // uTorrent
  'utorrent.exe',
  'uTorrent.exe',
  'utorrentweb.exe',
  'uTorrentWeb.exe',
  // BitTorrent (official)
  'bittorrent.exe',
  'BitTorrent.exe',
  'bittorrentweb.exe',
  'BitTorrentWeb.exe',
  // Transmission
  'transmission.exe',
  'Transmission.exe',
  'transmission-qt.exe',
  'Transmission-qt.exe',
  'transmission-daemon.exe',
  // Deluge
  'deluge.exe',
  'Deluge.exe',
  'deluged.exe',
  // BitComet
  'bitcomet.exe',
  'BitComet.exe',
  // Tixati
  'tixati.exe',
  'Tixati.exe',
  // BiglyBT & Vuze
  'biglybt.exe',
  'BiglyBT.exe',
  'vuze.exe',
  'Vuze.exe',
  // Tribler
  'tribler.exe',
  'Tribler.exe',
  // PicoTorrent
  'picotorrent.exe',
  'PicoTorrent.exe',
  // Free Download Manager
  'fdm.exe',
  'freedownloadmanager.exe',
  'FreeDownloadManager.exe',
  // Motrix & Aria2
  'aria2c.exe',
  'motrix.exe',
  'Motrix.exe'
]

export const DISCORD_VOICE_UDP_PORTS = ['19294:19344', '50000:50100']
