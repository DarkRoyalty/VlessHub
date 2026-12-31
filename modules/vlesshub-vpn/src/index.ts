import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';

export type VpnRuntimeStatus = {
  state: 'engine_not_ready' | 'idle' | 'starting' | 'connected' | 'stopping' | 'error';
  connected: boolean;
  tunnelEstablished: boolean;
};

type VlessHubVpnNative = {
  hasPermission(): boolean;
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): boolean;
  getStatus(): VpnRuntimeStatus;
};

const nativeModule =
  Platform.OS === 'android'
    ? requireNativeModule<VlessHubVpnNative>('VlessHubVpn')
    : null;

export const vpnRuntime = {
  isAvailable: Platform.OS === 'android' && nativeModule !== null,
  hasPermission: () => nativeModule?.hasPermission() ?? false,
  requestPermission: () =>
    nativeModule
      ? nativeModule.requestPermission()
      : Promise.reject(new Error('Android VPN service is available only in an Android native build.')),
  start: () =>
    nativeModule
      ? nativeModule.start()
      : Promise.reject(new Error('Android VPN service is unavailable.')),
  stop: () => nativeModule?.stop() ?? false,
  getStatus: (): VpnRuntimeStatus =>
    nativeModule?.getStatus() ?? {
      state: 'engine_not_ready',
      connected: false,
      tunnelEstablished: false,
    },
};
