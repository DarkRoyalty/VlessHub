import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { isVlessProfile, parseVlessUri, type VlessProfile } from './src/core/vless/parseVlessUri';
import { buildXrayConfig } from './src/core/vless/buildXrayConfig';
import { vpnRuntime, type NetworkDiagnostics, type UiPreferences } from './modules/vlesshub-vpn/src';
import SubscriptionManagerScreen from './src/subscriptions/SubscriptionManagerScreen';

type VlessProfileSummary = Pick<VlessProfile, 'name' | 'address' | 'port' | 'security' | 'network'> & { favorite: boolean };

const toSummary = (value: VlessProfile): VlessProfileSummary => ({
  name: value.name,
  address: value.address,
  port: value.port,
  security: value.security,
  network: value.network,
  favorite: value.favorite === true,
});

const emptyDiagnostics: NetworkDiagnostics = {
  accessNetworkKind: 'unknown',
  validated: false,
  metered: true,
  observedDurationMs: 0,
  networkChangesLast15Min: 0,
  millisecondsSinceLastChange: null,
  latencyMs: null,
  packetLossPercent: null,
};

const App = () => {
  const [link, setLink] = useState('');
  const [profiles, setProfiles] = useState<VlessProfileSummary[]>([]);
  const [error, setError] = useState('');
  const [storageReady, setStorageReady] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [screen, setScreen] = useState<'home' | 'settings' | 'diagnostics' | 'subscriptions'>('home');
  const [compactCards, setCompactCards] = useState(false);
  const [hideAddresses, setHideAddresses] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editedName, setEditedName] = useState('');
  const [diagnostics, setDiagnostics] = useState<NetworkDiagnostics>(emptyDiagnostics);
  const [vpnStatus, setVpnStatus] = useState(vpnRuntime.getStatus());
  const [connectingIndex, setConnectingIndex] = useState<number | null>(null);

  const refreshDiagnostics = useCallback(() => {
    setDiagnostics(vpnRuntime.getNetworkDiagnostics());
  }, []);

  const updateUiPreference = async (key: keyof UiPreferences, value: boolean) => {
    const next: UiPreferences = {
      compactCards: key === 'compactCards' ? value : compactCards,
      hideAddresses: key === 'hideAddresses' ? value : hideAddresses,
    };
    setCompactCards(next.compactCards);
    setHideAddresses(next.hideAddresses);
    try {
      await vpnRuntime.saveUiPreferences(JSON.stringify(next));
      setError('');
    } catch {
      setError('Не удалось сохранить настройки интерфейса. Изменения действуют до закрытия приложения.');
    }
  };

  useEffect(() => {
    let active = true;
    vpnRuntime.loadProfiles()
      .then((stored) => {
        if (!active) return;
        if (stored) {
          const parsed: unknown = JSON.parse(stored);
          if (!Array.isArray(parsed) || parsed.length > 100 || !parsed.every(isVlessProfile)) {
            throw new Error('Stored profile data has an invalid shape');
          }
          setProfiles(parsed.map(toSummary));
        }
        setStorageReady(true);
      })
      .catch(() => {
        if (active) {
        setStorageFailed(true);
        setError('Не удалось открыть защищённое хранилище. Сохранение отключено, чтобы не перезаписать данные.');
      }
      });
    try {
      const preferences = vpnRuntime.loadUiPreferences();
      if (active) {
        setCompactCards(preferences.compactCards);
        setHideAddresses(preferences.hideAddresses);
      }
    } catch {
      // Keep safe defaults if preferences cannot be read.
    }
    refreshDiagnostics();
    return () => { active = false; };
  }, [refreshDiagnostics]);

  useEffect(() => {
    const timer = setInterval(() => setVpnStatus(vpnRuntime.getStatus()), 700);
    return () => clearInterval(timer);
  }, []);

  const handleConnect = async (index: number) => {
    setConnectingIndex(index);
    setError('');
    try {
      const stored = await vpnRuntime.loadProfiles();
      const existing: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(existing) || !existing.every(isVlessProfile)) {
        throw new Error('Не удалось прочитать профиль из защищённого хранилища.');
      }
      const profile = existing[index] as VlessProfile | undefined;
      if (!profile) throw new Error('Выбранный профиль больше не существует.');

      if (!vpnRuntime.hasPermission()) {
        const granted = await vpnRuntime.requestPermission();
        if (!granted) throw new Error('Разрешение Android VPN не предоставлено.');
      }

      await vpnRuntime.start(buildXrayConfig(profile));
      setVpnStatus(vpnRuntime.getStatus());
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : 'Не удалось запустить VPN.');
      setVpnStatus(vpnRuntime.getStatus());
    } finally {
      setConnectingIndex(null);
    }
  };

  const handleDisconnect = () => {
    vpnRuntime.stop();
    setVpnStatus(vpnRuntime.getStatus());
  };

  const handleImport = async () => {
    const result = parseVlessUri(link);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    try {
      const stored = await vpnRuntime.loadProfiles();
      const existing: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(existing) || existing.length > 100 || !existing.every(isVlessProfile)) {
        throw new Error('Stored profiles are invalid');
      }
      const next = [...existing, result.profile] as VlessProfile[];
      if (next.length > 100) {
        setError('Достигнут лимит в 100 профилей.');
        return;
      }
      await vpnRuntime.saveProfiles(JSON.stringify(next));
      setProfiles(next.map(toSummary));
      setError('');
      setLink('');
    } catch {
      setError('Не удалось безопасно сохранить профиль. Проверьте защищённое хранилище.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProfile = async (index: number) => {
    setSaving(true);
    try {
      const stored = await vpnRuntime.loadProfiles();
      const existing: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(existing) || !existing.every(isVlessProfile)) {
        throw new Error('Stored profiles are invalid');
      }
      const next = existing.filter((_, itemIndex) => itemIndex !== index) as VlessProfile[];
      await vpnRuntime.saveProfiles(JSON.stringify(next));
      setProfiles(next.map(toSummary));
      setError('');
    } catch {
      setError('Не удалось удалить профиль из защищённого хранилища.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFavorite = async (index: number) => {
    setSaving(true);
    try {
      const stored = await vpnRuntime.loadProfiles();
      const existing: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(existing) || !existing.every(isVlessProfile)) throw new Error('Stored profiles are invalid');
      const next = existing.map((profile, itemIndex) =>
        itemIndex === index ? { ...profile, favorite: profile.favorite !== true } : profile
      ) as VlessProfile[];
      await vpnRuntime.saveProfiles(JSON.stringify(next));
      setProfiles(next.map(toSummary));
      setError('');
    } catch {
      setError('Не удалось обновить избранное.');
    } finally {
      setSaving(false);
    }
  };

  const handleRenameProfile = async (index: number) => {
    const name = editedName.trim();
    if (!name || name.length > 64) {
      setError('Название должно содержать от 1 до 64 символов.');
      return;
    }
    setSaving(true);
    try {
      const stored = await vpnRuntime.loadProfiles();
      const existing: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(existing) || !existing.every(isVlessProfile)) throw new Error('Stored profiles are invalid');
      const next = existing.map((profile, itemIndex) =>
        itemIndex === index ? { ...profile, name } : profile
      ) as VlessProfile[];
      await vpnRuntime.saveProfiles(JSON.stringify(next));
      setProfiles(next.map(toSummary));
      setEditingIndex(null);
      setEditedName('');
      setError('');
    } catch {
      setError('Не удалось переименовать профиль.');
    } finally {
      setSaving(false);
    }
  };

  const formatDuration = (milliseconds: number) => {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return hours > 0 ? hours + ' ч ' + minutes + ' мин' : minutes + ' мин';
  };

  const networkLabel: Record<string, string> = {
    wifi: 'Wi-Fi',
    cellular: 'Мобильная сеть',
    ethernet: 'Ethernet',
    bluetooth: 'Bluetooth',
    wifi_aware: 'Wi-Fi Aware',
    vpn: 'Другая VPN-сеть',
    other: 'Другая сеть',
    none: 'Нет сети',
    unknown: 'Неизвестно',
  };

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.brandMark}><Text style={styles.brandMarkText}>V</Text></View>
      <View style={styles.brandBlock}>
        <Text style={styles.brand}>VlessHub</Text>
        <Text style={styles.tagline}>Управление профилями и приватностью</Text>
      </View>
      <TouchableOpacity style={styles.navButton} onPress={() => setScreen(screen === 'settings' ? 'home' : 'settings')}>
        <Text style={styles.navButtonText}>{screen === 'settings' ? 'ГЛАВНАЯ' : 'НАСТРОЙКИ'}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.navButton, { marginLeft: 6 }]} onPress={() => setScreen(screen === 'subscriptions' ? 'home' : 'subscriptions')}>
        <Text style={styles.navButtonText}>{screen === 'subscriptions' ? 'ГЛАВНАЯ' : 'ПОДПИСКИ'}</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#080D1A" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {renderHeader()}

        {screen === 'subscriptions' ? (
          <SubscriptionManagerScreen />
        ) : screen === 'settings' ? (
          <>
            <Text style={styles.pageTitle}>Настройки</Text>
            <Text style={styles.pageDescription}>Параметры интерфейса и защиты локальных данных.</Text>
            <View style={styles.settingsCard}>
              <View style={styles.settingRow}>
                <View style={styles.settingTextBlock}>
                  <Text style={styles.settingTitle}>Компактные карточки</Text>
                  <Text style={styles.settingDescription}>Уменьшить отступы в списке профилей.</Text>
                </View>
                <Switch value={compactCards} onValueChange={(value) => { void updateUiPreference('compactCards', value); }} trackColor={{ false: '#34445F', true: '#4D75F5' }} />
              </View>
              <View style={styles.settingDivider} />
              <View style={styles.settingRow}>
                <View style={styles.settingTextBlock}>
                  <Text style={styles.settingTitle}>Скрывать адреса</Text>
                  <Text style={styles.settingDescription}>Не показывать адреса серверов на главном экране.</Text>
                </View>
                <Switch value={hideAddresses} onValueChange={(value) => { void updateUiPreference('hideAddresses', value); }} trackColor={{ false: '#34445F', true: '#4D75F5' }} />
              </View>
            </View>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => setScreen('diagnostics')}>
              <Text style={styles.secondaryButtonText}>Открыть диагностику сети</Text>
            </TouchableOpacity>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Защита профилей</Text>
              <Text style={styles.infoBody}>Конфигурации хранятся локально в зашифрованном виде с использованием Android Keystore. Не отправляйте UUID и полные ссылки третьим лицам.</Text>
            </View>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Состояние движка</Text>
              <Text style={styles.infoBody}>VPN работает через Android VpnService и Xray. Статус CONNECTED выставляется только после успешной HTTPS-проверки трафика через туннель.</Text>
            </View>
          </>
        ) : screen === 'diagnostics' ? (
          <>
            <View style={styles.pageHeadingRow}>
              <Text style={styles.pageTitle}>Диагностика</Text>
              <TouchableOpacity onPress={refreshDiagnostics} style={styles.refreshButton}><Text style={styles.refreshText}>ОБНОВИТЬ</Text></TouchableOpacity>
            </View>
            <Text style={styles.pageDescription}>Пассивная информация об обычном сетевом подключении устройства.</Text>
            <View style={styles.diagnosticCard}>
              <Text style={styles.diagnosticLabel}>ТИП СЕТИ</Text>
              <Text style={styles.diagnosticValue}>{networkLabel[diagnostics.accessNetworkKind] || 'Неизвестно'}</Text>
              <View style={styles.diagnosticDivider} />
              <Text style={styles.diagnosticLabel}>ДОСТУП К ИНТЕРНЕТУ</Text>
              <Text style={styles.diagnosticValue}>{diagnostics.validated ? 'Система подтвердила доступ' : 'Не подтверждён'}</Text>
              <View style={styles.diagnosticDivider} />
              <Text style={styles.diagnosticLabel}>ТАРИФИКАЦИЯ</Text>
              <Text style={styles.diagnosticValue}>{diagnostics.metered ? 'Сеть с учётом трафика' : 'Сеть без тарификации'}</Text>
              <View style={styles.diagnosticDivider} />
              <Text style={styles.diagnosticLabel}>ВРЕМЯ НАБЛЮДЕНИЯ</Text>
              <Text style={styles.diagnosticValue}>{formatDuration(diagnostics.observedDurationMs)}</Text>
              <View style={styles.diagnosticDivider} />
              <Text style={styles.diagnosticLabel}>СМЕН СЕТИ ЗА 15 МИНУТ</Text>
              <Text style={styles.diagnosticValue}>{diagnostics.networkChangesLast15Min}</Text>
              <View style={styles.diagnosticDivider} />
              <Text style={styles.diagnosticLabel}>ПОСЛЕ ПОСЛЕДНЕЙ СМЕНЫ</Text>
              <Text style={styles.diagnosticValue}>{diagnostics.millisecondsSinceLastChange === null ? 'Нет данных' : formatDuration(diagnostics.millisecondsSinceLastChange)}</Text>
            </View>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Важно</Text>
              <Text style={styles.infoBody}>Здесь нет проверки доступности VLESS/VMess-серверов. Задержка и потери пакетов не измеряются; обычное состояние сети нельзя считать Ping прокси.</Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.statusCard}>
              <View style={styles.statusTopRow}>
                <Text style={styles.sectionEyebrow}>СОСТОЯНИЕ VPN</Text>
                <View style={styles.statusPill}><View style={[styles.statusDot, vpnStatus.connected && styles.statusDotConnected]} /><Text style={styles.statusPillText}>{vpnStatus.connected ? 'Подключено' : vpnStatus.state === 'verifying' ? 'Проверка трафика' : vpnStatus.state === 'starting' ? 'Запуск' : vpnStatus.state === 'error' ? 'Ошибка' : 'Отключено'}</Text></View>
              </View>
              <Text style={styles.statusTitle}>VlessHub</Text>
              <Text style={styles.statusDescription}>{vpnStatus.connected ? (vpnStatus.trafficVerified ? 'HTTPS-проверка через туннель прошла успешно. IP до подключения: ' + (vpnStatus.ipBefore || 'неизвестен') + '. IP через VPN: ' + (vpnStatus.ipAfter || 'неизвестен') + '.' : 'Xray запущен, но сервис проверки IP недоступен. VPN не остановлен. ' + (vpnStatus.verificationError || 'Проверку можно повторить позже.')) : vpnStatus.state === 'verifying' ? 'Xray запущен. Выполняется проверка HTTPS через TUN.' : vpnStatus.state === 'starting' ? 'Android создаёт TUN и запускает Xray.' : vpnStatus.state === 'error' ? (vpnStatus.error || 'Xray не смог запустить туннель.') : 'Выберите сохранённый профиль ниже, чтобы запустить Xray через Android VpnService.'}</Text>
              {(vpnStatus.connected || vpnStatus.state === 'starting' || vpnStatus.state === 'verifying') ? (
                <TouchableOpacity style={styles.connectButton} onPress={handleDisconnect}>
                  <Text style={styles.connectButtonText}>ОСТАНОВИТЬ VPN</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Мои профили</Text>
              <Text style={styles.sectionCount}>{storageReady ? profiles.length + ' / 100' : storageFailed ? 'Хранилище недоступно' : 'Загрузка…'}</Text>
            </View>

            {profiles.length ? profiles.map((item, index) => (
              <View key={String(index)} style={[styles.profileCard, compactCards && styles.profileCardCompact]}>
                <View style={styles.profileIcon}><Text style={styles.profileIconText}>V</Text></View>
                <View style={styles.profileInfo}>
                  {editingIndex === index ? (
                    <View style={styles.renameRow}>
                      <TextInput value={editedName} onChangeText={setEditedName} maxLength={64} autoFocus style={styles.renameInput} placeholder="Название профиля" placeholderTextColor="#68758E" />
                      <TouchableOpacity onPress={() => handleRenameProfile(index)} disabled={saving} style={styles.smallAction}><Text style={styles.smallActionText}>СОХР.</Text></TouchableOpacity>
                      <TouchableOpacity onPress={() => { setEditingIndex(null); setEditedName(''); }} style={styles.smallAction}><Text style={styles.smallActionText}>✕</Text></TouchableOpacity>
                    </View>
                  ) : <Text style={styles.profileName} numberOfLines={1}>{item.name}</Text>}
                  <Text style={styles.profileAddress} numberOfLines={1}>{hideAddresses ? 'Адрес скрыт' : item.address + ':' + item.port}</Text>
                  <Text style={styles.profileMeta}>{item.security.toUpperCase()} · {item.network.toUpperCase()}</Text>
                </View>
                <View style={styles.profileActions}>
                  <TouchableOpacity style={styles.iconAction} onPress={() => handleToggleFavorite(index)} disabled={saving}>
                    <Text style={styles.favoriteText}>{item.favorite ? '★' : '☆'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.iconAction} onPress={() => { setEditingIndex(index); setEditedName(item.name); }} disabled={saving || editingIndex !== null}>
                    <Text style={styles.smallActionText}>✎</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.profileConnectButton}
                    onPress={() => handleConnect(index)}
                    disabled={saving || connectingIndex !== null || vpnStatus.connected || vpnStatus.state === 'starting' || vpnStatus.state === 'verifying'}
                  >
                    <Text style={styles.profileConnectButtonText}>{connectingIndex === index ? 'ЗАПУСК…' : 'ПОДКЛЮЧИТЬ'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.deleteButton} onPress={() => handleDeleteProfile(index)} disabled={saving || connectingIndex !== null}>
                    <Text style={styles.deleteButtonText}>УДАЛИТЬ</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )) : (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Пока нет конфигураций</Text>
                <Text style={styles.emptyDescription}>Добавьте VLESS-ссылку. Данные будут проверены локально и сохранены в защищённом хранилище.</Text>
              </View>
            )}

            <View style={styles.importCard}>
              <Text style={styles.sectionTitle}>Добавить VLESS-профиль</Text>
              <Text style={styles.importDescription}>Вставьте ссылку формата vless://. Сейчас доступен локальный разбор VLESS; другие форматы не будут ошибочно приниматься как поддерживаемые.</Text>
              <TextInput
                value={link}
                onChangeText={(value) => { setLink(value); setError(''); }}
                placeholder="vless://…"
                placeholderTextColor="#68758E"
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
                textAlignVertical="top"
              />
              {error ? <Text style={styles.errorText}>{error}</Text> : null}
              <TouchableOpacity style={[styles.importButton, (!link.trim() || !storageReady) && styles.importButtonDisabled]} onPress={handleImport} disabled={!link.trim() || !storageReady || saving}>
                <Text style={styles.importButtonText}>{saving ? 'Сохранение…' : storageFailed ? 'Хранилище недоступно' : !storageReady ? 'Подготовка хранилища…' : 'Проверить и добавить'}</Text>
              </TouchableOpacity>
              <Text style={styles.privacyNote}>UUID и полная ссылка не выводятся в карточках. Не публикуйте конфигурации: они могут содержать данные доступа.</Text>
            </View>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => setScreen('diagnostics')}>
              <Text style={styles.secondaryButtonText}>Диагностика сети</Text>
            </TouchableOpacity>
          </>
        )}

        <View style={styles.footer}>
          <Text style={styles.footerText}>VlessHub · Android</Text>
          <Text style={styles.footerSubtext}>Локальное хранение · Прозрачная диагностика</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#080D1A' },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 26 },
  brandMark: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#4D75F5', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  brandMarkText: { color: '#FFFFFF', fontSize: 25, fontWeight: '800' },
  brandBlock: { flex: 1 },
  brand: { color: '#FFFFFF', fontSize: 23, fontWeight: '800', letterSpacing: 0.2 },
  tagline: { color: '#8492AC', fontSize: 11, marginTop: 2 },
  navButton: { backgroundColor: '#1C2D4B', paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10 },
  navButtonText: { color: '#AFC4FF', fontSize: 9, fontWeight: '800' },
  pageTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginBottom: 7 },
  pageDescription: { color: '#94A2BA', fontSize: 12, lineHeight: 18, marginBottom: 18 },
  pageHeadingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  refreshButton: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#1C2D4B', borderRadius: 9 },
  refreshText: { color: '#AFC4FF', fontSize: 9, fontWeight: '800' },
  statusCard: { backgroundColor: '#111A2D', borderRadius: 24, borderWidth: 1, borderColor: '#263653', padding: 20, marginBottom: 26 },
  statusTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 },
  sectionEyebrow: { color: '#8190AB', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  statusPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#332D27', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E5A94D', marginRight: 7 },
  statusPillText: { color: '#E8D9C3', fontSize: 10, fontWeight: '700' },
  statusTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', marginBottom: 8 },
  statusDescription: { color: '#A0ADC4', fontSize: 13, lineHeight: 20, marginBottom: 18 },
  connectButton: { minHeight: 48, borderRadius: 15, backgroundColor: '#352532', alignItems: 'center', justifyContent: 'center' },
  connectButtonText: { color: '#F0A5B0', fontSize: 13, fontWeight: '800' },
  statusDotConnected: { backgroundColor: '#51D39A' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { color: '#F3F6FC', fontSize: 17, fontWeight: '800' },
  sectionCount: { color: '#8391A9', fontSize: 12 },
  emptyCard: { borderWidth: 1, borderColor: '#25334B', borderStyle: 'dashed', borderRadius: 18, padding: 18, marginBottom: 22, backgroundColor: '#0D1525' },
  emptyTitle: { color: '#E8EDF7', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  emptyDescription: { color: '#8795AE', fontSize: 12, lineHeight: 18 },
  profileCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111A2D', borderWidth: 1, borderColor: '#2A3A58', borderRadius: 18, padding: 14, marginBottom: 10 },
  profileCardCompact: { paddingVertical: 8 },
  profileIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: '#1C3264', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  profileIconText: { color: '#86A5FF', fontSize: 19, fontWeight: '800' },
  profileInfo: { flex: 1 },
  profileActions: { alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  iconAction: { minWidth: 30, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  favoriteText: { color: '#F5C96A', fontSize: 20, fontWeight: '800' },
  renameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  renameInput: { flex: 1, minWidth: 70, color: '#F2F5FB', fontSize: 12, borderBottomWidth: 1, borderBottomColor: '#4D75F5', paddingVertical: 3 },
  smallAction: { paddingHorizontal: 5, paddingVertical: 5 },
  smallActionText: { color: '#AFC4FF', fontSize: 9, fontWeight: '800' },
  profileName: { color: '#F2F5FB', fontSize: 14, fontWeight: '700', marginBottom: 3 },
  profileAddress: { color: '#A0ADC4', fontSize: 11 },
  profileMeta: { color: '#8198C7', fontSize: 10, marginTop: 4, fontWeight: '700' },
  profileConnectButton: { backgroundColor: '#1C3264', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, marginTop: 4, marginBottom: 4 },
  profileConnectButtonText: { color: '#AFC4FF', fontSize: 8, fontWeight: '800' },
  deleteButton: { backgroundColor: '#352532', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, marginLeft: 8 },
  deleteButtonText: { color: '#F0A5B0', fontSize: 8, fontWeight: '800' },
  importCard: { backgroundColor: '#111A2D', borderRadius: 20, borderWidth: 1, borderColor: '#263653', padding: 18, marginTop: 18 },
  importDescription: { color: '#94A2BA', fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 14 },
  input: { minHeight: 104, borderRadius: 13, borderWidth: 1, borderColor: '#34445F', backgroundColor: '#0A1221', color: '#F4F7FC', fontSize: 13, padding: 13, marginBottom: 12 },
  errorText: { color: '#FF8D9A', fontSize: 12, marginBottom: 10, lineHeight: 18 },
  importButton: { height: 48, borderRadius: 14, backgroundColor: '#4D75F5', alignItems: 'center', justifyContent: 'center' },
  importButtonDisabled: { backgroundColor: '#34425D', opacity: 0.65 },
  importButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  privacyNote: { color: '#75839B', fontSize: 10, lineHeight: 15, marginTop: 12 },
  settingsCard: { backgroundColor: '#111A2D', borderRadius: 18, borderWidth: 1, borderColor: '#263653', paddingHorizontal: 16, marginBottom: 18 },
  settingRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingTextBlock: { flex: 1, paddingRight: 14 },
  settingTitle: { color: '#F1F4FA', fontSize: 14, fontWeight: '700', marginBottom: 4 },
  settingDescription: { color: '#8D9BB2', fontSize: 11, lineHeight: 16 },
  settingDivider: { height: 1, backgroundColor: '#263653' },
  secondaryButton: { minHeight: 48, borderRadius: 13, backgroundColor: '#1C2D4B', alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  secondaryButtonText: { color: '#B9CCFF', fontSize: 13, fontWeight: '800' },
  infoCard: { backgroundColor: '#0D1525', borderWidth: 1, borderColor: '#25334B', borderRadius: 16, padding: 16, marginTop: 14 },
  infoTitle: { color: '#E7EDF8', fontSize: 13, fontWeight: '800', marginBottom: 7 },
  infoBody: { color: '#8998B1', fontSize: 11, lineHeight: 17 },
  diagnosticCard: { backgroundColor: '#111A2D', borderRadius: 18, borderWidth: 1, borderColor: '#263653', padding: 17 },
  diagnosticLabel: { color: '#8190AB', fontSize: 9, fontWeight: '800', letterSpacing: 1, marginBottom: 5 },
  diagnosticValue: { color: '#F2F5FB', fontSize: 14, fontWeight: '700' },
  diagnosticDivider: { height: 1, backgroundColor: '#263653', marginVertical: 13 },
  footer: { alignItems: 'center', marginTop: 28 },
  footerText: { color: '#65738B', fontSize: 11, fontWeight: '700' },
  footerSubtext: { color: '#4E5B72', fontSize: 10, marginTop: 4 },
});

export default App;
