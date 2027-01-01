export type VlessSecurity = 'none' | 'tls' | 'reality';

export interface VlessProfile {
  name: string;
  uuid: string;
  address: string;
  port: number;
  security: VlessSecurity;
  network: string;
  serverName?: string;
  fingerprint?: string;
  flow?: string;
  alpn?: string;
  host?: string;
  path?: string;
  serviceName?: string;
  publicKey?: string;
  shortId?: string;
  favorite?: boolean;
}

export type VlessParseResult =
  | { ok: true; profile: VlessProfile }
  | { ok: false; error: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUPPORTED_SECURITY = new Set(['none', 'tls', 'reality']);
const SUPPORTED_NETWORKS = new Set([
  'tcp',
  'raw',
  'ws',
  'grpc',
  'http',
  'httpupgrade',
  'xhttp',
  'splithttp',
  'kcp',
  'quic',
]);

function readOptional(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value ? value : undefined;
}

/**
 * Parses a VLESS share URI for local profile management.
 * This function does not establish a VPN connection or verify server availability.
 * The UUID is deliberately excluded from user-facing error messages.
 */
export function parseVlessUri(input: string): VlessParseResult {
  const value = input.trim();

  if (!value) {
    return { ok: false, error: 'Вставьте VLESS-ссылку.' };
  }

  if (value.length > 8192) {
    return { ok: false, error: 'Ссылка слишком длинная.' };
  }

  if (!/^vless:\/\//i.test(value)) {
    return { ok: false, error: 'Поддерживаются только ссылки формата vless://.' };
  }

  let uri: URL;
  try {
    uri = new URL(value);
  } catch {
    return { ok: false, error: 'Не удалось разобрать VLESS-ссылку.' };
  }

  let uuid: string;
  try {
    uuid = decodeURIComponent(uri.username);
  } catch {
    return { ok: false, error: 'Некорректный идентификатор профиля.' };
  }

  if (!UUID_PATTERN.test(uuid)) {
    return { ok: false, error: 'В ссылке отсутствует корректный UUID.' };
  }

  if (uri.password) {
    return { ok: false, error: 'Неожиданные данные авторизации в ссылке.' };
  }

  const address = uri.hostname.replace(/^\[|\]$/g, '').trim();
  const port = Number(uri.port);

  if (!address || address.length > 253) {
    return { ok: false, error: 'В ссылке указан некорректный адрес сервера.' };
  }

  if (!uri.port || !Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'В ссылке указан некорректный порт.' };
  }

  const params = uri.searchParams;
  const encryption = params.get('encryption');
  if (encryption && encryption !== 'none') {
    return { ok: false, error: 'Неподдерживаемый параметр encryption.' };
  }

  const securityValue = (params.get('security') || 'none').toLowerCase();
  if (!SUPPORTED_SECURITY.has(securityValue)) {
    return { ok: false, error: 'Неизвестный тип защиты соединения.' };
  }

  const network = (params.get('type') || 'tcp').toLowerCase();
  if (!SUPPORTED_NETWORKS.has(network)) {
    return { ok: false, error: 'Этот транспорт пока не поддерживается.' };
  }

  let name = address;
  try {
    const fragment = decodeURIComponent(uri.hash.replace(/^#/, '')).trim();
    if (fragment) name = fragment.slice(0, 64);
  } catch {
    return { ok: false, error: 'Некорректное имя профиля в ссылке.' };
  }

  const profile: VlessProfile = {
    name,
    uuid,
    address,
    port,
    security: securityValue as VlessSecurity,
    network,
    serverName: readOptional(params, 'sni'),
    fingerprint: readOptional(params, 'fp'),
    flow: readOptional(params, 'flow'),
    alpn: readOptional(params, 'alpn'),
    host: readOptional(params, 'host'),
    path: readOptional(params, 'path'),
    serviceName: readOptional(params, 'serviceName'),
    publicKey: readOptional(params, 'pbk'),
    shortId: readOptional(params, 'sid'),
  };

  return { ok: true, profile };
}


/**
 * Runtime guard for decrypted profile data. Stored JSON is untrusted input:
 * successful decryption alone does not make its shape safe to render.
 */
export function isVlessProfile(value: unknown): value is VlessProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;

  const profile = value as Record<string, unknown>;
  if (typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 64) return false;
  if (typeof profile.uuid !== 'string' || !UUID_PATTERN.test(profile.uuid)) return false;
  if (typeof profile.address !== 'string' || !profile.address.trim() || profile.address.length > 253) return false;
  if (typeof profile.port !== 'number' || !Number.isInteger(profile.port) || profile.port < 1 || profile.port > 65535) return false;
  if (typeof profile.security !== 'string' || !SUPPORTED_SECURITY.has(profile.security)) return false;
  if (typeof profile.network !== 'string' || !SUPPORTED_NETWORKS.has(profile.network)) return false;

  const optionalStringFields = [
    'serverName', 'fingerprint', 'flow', 'alpn', 'host', 'path',
    'serviceName', 'publicKey', 'shortId',
  ] as const;

  if (profile.favorite !== undefined && typeof profile.favorite !== 'boolean') return false;

  return optionalStringFields.every((field) => {
    const fieldValue = profile[field];
    return fieldValue === undefined || (
      typeof fieldValue === 'string' && fieldValue.length <= 4096
    );
  });
}
