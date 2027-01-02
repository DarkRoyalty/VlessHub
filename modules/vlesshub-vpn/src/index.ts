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

export type SubscriptionSource = {
  id: string; name: string; url: string; createdAt: number;
  lastSyncAt: number | null; lastSha256: string | null; lastError: string | null;
};
export type SubscriptionSnapshot = {
  sourceId: string; sha256: string; sizeBytes: number; createdAt: number; fileName: string;
};

type VlessHubVpnNative = {
  addSubscriptionSource(name: string, url: string): Promise<SubscriptionSource>;
  listSubscriptionSources(): Promise<SubscriptionSource[]>;
  renameSubscriptionSource(id: string, name: string): Promise<void>;
  updateSubscriptionSource(id: string, name: string, url: string): Promise<void>;
  deleteSubscriptionSource(id: string): Promise<void>;
  syncSubscriptionSource(id: string): Promise<SubscriptionSnapshot>;
  scheduleSubscriptionSync(): Promise<void>;
  listSubscriptionSnapshots(sourceId: string | null): Promise<SubscriptionSnapshot[]>;
  readSubscriptionSnapshot(sourceId: string, fileName: string): Promise<string>;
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

export const subscriptionManager = {
  isAvailable: Platform.OS === 'android' && nativeModule !== null,
  addSource: (name: string, url: string) => nativeModule
    ? nativeModule.addSubscriptionSource(name, url) : unavailable(),
  listSources: () => nativeModule ? nativeModule.listSubscriptionSources() : unavailable(),
  renameSource: (id: string, name: string) => nativeModule
    ? nativeModule.renameSubscriptionSource(id, name) : unavailable(),
  updateSource: (id: string, name: string, url: string) => nativeModule
    ? nativeModule.updateSubscriptionSource(id, name, url) : unavailable(),
  deleteSource: (id: string) => nativeModule
    ? nativeModule.deleteSubscriptionSource(id) : unavailable(),
  syncSource: (id: string) => nativeModule
    ? nativeModule.syncSubscriptionSource(id) : unavailable(),
  syncNow: () => nativeModule ? nativeModule.scheduleSubscriptionSync() : unavailable(),
  listSnapshots: (sourceId: string | null = null) => nativeModule
    ? nativeModule.listSubscriptionSnapshots(sourceId) : unavailable(),
  readSnapshot: (sourceId: string, fileName: string) => nativeModule
    ? nativeModule.readSubscriptionSnapshot(sourceId, fileName) : unavailable(),
};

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
