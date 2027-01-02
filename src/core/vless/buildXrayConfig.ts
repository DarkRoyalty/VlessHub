import type { VlessProfile } from './parseVlessUri';

type JsonObject = Record<string, unknown>;

const splitAlpn = (value?: string) =>
  value?.split(',').map((item) => item.trim()).filter(Boolean);

export function buildXrayConfig(profile: VlessProfile): string {
  const network = profile.network === 'tcp' ? 'raw' : profile.network;
  const streamSettings: JsonObject = {
    network,
    security: profile.security,
  };

  if (profile.security === 'tls') {
    streamSettings.tlsSettings = {
      serverName: profile.serverName || profile.address,
      fingerprint: profile.fingerprint || 'chrome',
      ...(splitAlpn(profile.alpn) ? { alpn: splitAlpn(profile.alpn) } : {}),
    };
  } else if (profile.security === 'reality') {
    if (!profile.publicKey || !profile.shortId) {
      throw new Error('Для Reality-профиля необходимы public key и short ID.');
    }
    streamSettings.realitySettings = {
      serverName: profile.serverName || profile.address,
      fingerprint: profile.fingerprint || 'chrome',
      publicKey: profile.publicKey,
      shortId: profile.shortId,
      spiderX: '/',
    };
  }

  switch (network) {
    case 'raw':
      break;
    case 'ws':
      streamSettings.wsSettings = {
        path: profile.path || '/',
        headers: profile.host ? { Host: profile.host } : {},
      };
      break;
    case 'grpc':
      streamSettings.grpcSettings = {
        serviceName: profile.serviceName || '',
        multiMode: false,
      };
      break;
    case 'httpupgrade':
      streamSettings.httpupgradeSettings = {
        path: profile.path || '/',
        host: profile.host || '',
      };
      break;
    case 'xhttp':
    case 'splithttp':
      streamSettings.network = 'xhttp';
      streamSettings.xhttpSettings = {
        path: profile.path || '/',
        host: profile.host || '',
        mode: 'auto',
      };
      break;
    default:
      throw new Error(`Транспорт ${profile.network} пока не поддержан генератором Xray-конфигурации.`);
  }

  const user: JsonObject = {
    id: profile.uuid,
    encryption: 'none',
    ...(profile.flow ? { flow: profile.flow } : {}),
  };

  const outbound: JsonObject = {
    tag: 'proxy',
    protocol: 'vless',
    settings: {
      vnext: [{
        address: profile.address,
        port: profile.port,
        users: [user],
      }],
    },
    streamSettings,
  };

  return JSON.stringify({
    log: { loglevel: 'warning' },
    inbounds: [{
      tag: 'tun-in',
      port: 0,
      protocol: 'tun',
      settings: { mtu: 1500 },
    }],
    outbounds: [outbound],
  });
}
