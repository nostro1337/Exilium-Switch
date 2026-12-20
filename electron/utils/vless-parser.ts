export {
  DEFAULT_REALITY_SNI,
  DEFAULT_UTLS_FINGERPRINT,
  TELEGRAM_IP_CIDRS,
  RUSSIAN_AND_CIS_DOMAINS,
  DISCORD_DOMAINS,
  STREAMING_AND_AI_DOMAINS,
  TORRENT_TRACKER_DOMAINS,
  TORRENT_PROCESSES,
  DISCORD_VOICE_UDP_PORTS
} from './parser/routing-rules'

export { safeDecodeURIComponent, parseHysteria2PortRanges, parseHopInterval, parseProxyUri, type ParsedProxyUri } from './parser/uri-parser'
export { buildSingBoxConfig, convertVlessToSingBoxConfig, convertProxyLinkToSingBoxConfig, type OfficeNetworkOptions } from './parser/config-builder'
export { patchConfigWithTorrentRouting, migrateLegacyConfig } from './parser/config-migrator'
