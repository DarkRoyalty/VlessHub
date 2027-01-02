import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';

export type VpnRuntimeStatus = {
  state: 'engine_not_ready' | 'idle' | 'starting' | 'verifying' | 'connected' | 'stopping' | 'error';
  connected: boolean;
  tunnelEstablished: boolean;
  ipBefore?: string | null;
  ipAfter?: string | null;
  trafficVerified?: boolean;
  verificationError?: string | null;
  error?: string | null;
};

export type NetworkObservation = {
  accessNetworkKind: 'wifi' | 'cellular' | 'ethernet' | 'bluetooth' | 'wifi_aware' | 'vpn' | 'other' | 'none' | 'unknown';
  validated: boolean;
  metered: boolean;
};

export type UiPreferences = { compactCards: boolean; hideAddresses: boolean };

export type NetworkDiagnostics = NetworkObservation & {
  observedDurationMs: number;
  networkChangesLast15Min: number;
  millisecondsSinceLastChange: number | null;
  latencyMs: number | null;
  packetLossPercent: number | null;
};

type VlessHubVpnNative = {
  hasPermission(): boolean;
  requestPermission(): Promise<boolean>;
  saveProfiles(json: string): Promise<void>;
  loadProfiles(): Promise<string | null>;
  clearProfiles(): Promise<void>;
  loadUiPreferences(): UiPreferences;
  saveUiPreferences(json: string): Promise<void>;
  start(configJson: string): Promise<void>;
  stop(): boolean;
  getStatus(): VpnRuntimeStatus;
  getNetworkObservation(): NetworkObservation;
  getNetworkDiagnostics(): NetworkDiagnostics;
};

const nativeModule =
  Platform.OS === 'android'
    ? requireNativeModule<VlessHubVpnNative>('VlessHubVpn')
    : null;

const unavailable = () =>
  Promise.reject(new Error('Secure profile storage is available only in an Android native build.'));

export const vpnRuntime = {
  isAvailable: Platform.OS === 'android' && nativeModule !== null,
  hasPermission: () => nativeModule?.hasPermission() ?? false,
  requestPermission: () =>
    nativeModule
      ? nativeModule.requestPermission()
      : Promise.reject(new Error('Android VPN service is available only in an Android native build.')),
  saveProfiles: (json: string) => nativeModule ? nativeModule.saveProfiles(json) : unavailable(),
  loadProfiles: () => nativeModule ? nativeModule.loadProfiles() : unavailable(),
  clearProfiles: () => nativeModule ? nativeModule.clearProfiles() : unavailable(),
  loadUiPreferences: (): UiPreferences => nativeModule?.loadUiPreferences() ?? { compactCards: false, hideAddresses: false },
  saveUiPreferences: (json: string) => nativeModule ? nativeModule.saveUiPreferences(json) : unavailable(),
  start: (configJson: string) =>
    nativeModule
      ? nativeModule.start(configJson)
      : Promise.reject(new Error('Android VPN service is unavailable.')),
  stop: () => nativeModule?.stop() ?? false,
  getNetworkObservation: (): NetworkObservation =>
    nativeModule?.getNetworkObservation() ?? {
      accessNetworkKind: 'unknown',
      validated: false,
      metered: true,
    },
  getNetworkDiagnostics: (): NetworkDiagnostics =>
    nativeModule?.getNetworkDiagnostics() ?? {
      accessNetworkKind: 'unknown',
      validated: false,
      metered: true,
      observedDurationMs: 0,
      networkChangesLast15Min: 0,
      millisecondsSinceLastChange: null,
      latencyMs: null,
      packetLossPercent: null,
    },
  getStatus: (): VpnRuntimeStatus =>
    nativeModule?.getStatus() ?? {
      state: 'engine_not_ready',
      connected: false,
      tunnelEstablished: false,
    },
};
