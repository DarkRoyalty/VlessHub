import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { isVlessProfile, parseVlessUri, type VlessProfile } from './src/core/vless/parseVlessUri';
import { vpnRuntime } from './modules/vlesshub-vpn/src';

type VlessProfileSummary = Pick<VlessProfile, 'name' | 'address' | 'port' | 'security' | 'network'>;

const toProfileSummary = (value: VlessProfile): VlessProfileSummary => ({
  name: value.name,
  address: value.address,
  port: value.port,
  security: value.security,
  network: value.network,
});

const App = () => {
  const [link, setLink] = useState('');
  // UI state contains display-safe fields only; UUID and transport secrets stay out of React state.
  const [profile, setProfile] = useState<VlessProfileSummary | null>(null);
  const [error, setError] = useState('');
  const [storageReady, setStorageReady] = useState(false);
  const [saving, setSaving] = useState(false);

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
          if (parsed.length > 0) {
            setProfile(toProfileSummary(parsed[0]));
          }
        }
        setStorageReady(true);
      })
      .catch(() => {
        // Keep importing disabled rather than overwrite data that could not be decrypted.
        if (active) setError('Не удалось открыть защищённое хранилище профилей. Сохранение отключено, чтобы не перезаписать данные.');
      });
    return () => { active = false; };
  }, []);

  const handleImport = async () => {
    const result = parseVlessUri(link);
    if (!result.ok) {
      setError(result.error);
      setProfile(null);
      return;
    }

    setSaving(true);
    try {
      await vpnRuntime.saveProfiles(JSON.stringify([result.profile]));
      setProfile(toProfileSummary(result.profile));
      setError('');
      setLink('');
    } catch {
      setError('Не удалось безопасно сохранить профиль. Проверьте доступность хранилища.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProfile = async () => {
    setSaving(true);
    try {
      await vpnRuntime.clearProfiles();
      setProfile(null);
      setError('');
    } catch {
      setError('Не удалось удалить сохранённый профиль.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#080D1A" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>V</Text>
          </View>
          <View>
            <Text style={styles.brand}>VlessHub</Text>
            <Text style={styles.tagline}>Ваше подключение под контролем</Text>
          </View>
        </View>

        <View style={styles.statusCard}>
          <View style={styles.statusTopRow}>
            <Text style={styles.sectionEyebrow}>СОСТОЯНИЕ VPN</Text>
            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusPillText}>Не подключено</Text>
            </View>
          </View>
          <Text style={styles.statusTitle}>Защищённое соединение</Text>
          <Text style={styles.statusDescription}>
            VPN-движок ещё не подключён. Мы не будем показывать фиктивный статус активного туннеля.
          </Text>
          <View style={styles.connectButtonDisabled}>
            <ActivityIndicator size="small" color="#9AA8C2" />
            <Text style={styles.connectButtonText}>Подготовка VPN-движка</Text>
          </View>
          <Text style={styles.helperText}>Подключение станет доступно после интеграции и проверки нативного движка.</Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Мои конфигурации</Text>
          <Text style={styles.sectionCount}>{storageReady ? (profile ? '1 профиль' : '0 профилей') : 'Загрузка…'}</Text>
        </View>

        {profile ? (
          <View style={styles.profileCard}>
            <View style={styles.profileIcon}><Text style={styles.profileIconText}>V</Text></View>
            <View style={styles.profileInfo}>
              <Text style={styles.profileName} numberOfLines={1}>{profile.name}</Text>
              <Text style={styles.profileAddress} numberOfLines={1}>{profile.address}:{profile.port}</Text>
              <Text style={styles.profileMeta}>{profile.security.toUpperCase()} · {profile.network.toUpperCase()}</Text>
            </View>
            <TouchableOpacity style={styles.profileBadge} onPress={handleDeleteProfile} disabled={saving}>
              <Text style={styles.profileBadgeText}>УДАЛИТЬ</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Пока нет конфигураций</Text>
            <Text style={styles.emptyDescription}>Добавьте собственный VLESS-профиль или выберите сервер VlessHub, когда каталог будет подключён.</Text>
          </View>
        )}

        <View style={styles.importCard}>
          <Text style={styles.sectionTitle}>Добавить VLESS</Text>
          <Text style={styles.importDescription}>Вставьте ссылку конфигурации. Данные проверяются локально на устройстве.</Text>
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
          <TouchableOpacity
            style={[styles.importButton, !link.trim() && styles.importButtonDisabled]}
            onPress={handleImport}
            disabled={!link.trim() || !storageReady || saving}
            activeOpacity={0.85}
          >
            <Text style={styles.importButtonText}>{saving ? 'Сохранение…' : !storageReady ? 'Подготовка хранилища…' : 'Проверить и добавить'}</Text>
          </TouchableOpacity>
          <Text style={styles.privacyNote}>Профиль сохраняется локально в зашифрованном виде с ключом Android Keystore. UUID и полная ссылка не выводятся на экран. Не публикуйте VLESS-ссылки.</Text>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>VlessHub · Android</Text>
          <Text style={styles.footerSubtext}>Стабильность и безопасность — в приоритете</Text>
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
  brand: { color: '#FFFFFF', fontSize: 23, fontWeight: '800', letterSpacing: 0.2 },
  tagline: { color: '#8492AC', fontSize: 12, marginTop: 2 },
  statusCard: { backgroundColor: '#111A2D', borderRadius: 24, borderWidth: 1, borderColor: '#263653', padding: 20, marginBottom: 28 },
  statusTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  sectionEyebrow: { color: '#8190AB', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  statusPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#222D42', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E5A94D', marginRight: 7 },
  statusPillText: { color: '#D5DDED', fontSize: 11, fontWeight: '600' },
  statusTitle: { color: '#FFFFFF', fontSize: 21, fontWeight: '800', marginBottom: 8 },
  statusDescription: { color: '#A0ADC4', fontSize: 13, lineHeight: 20, marginBottom: 20 },
  connectButtonDisabled: { minHeight: 52, borderRadius: 16, backgroundColor: '#26334B', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  connectButtonText: { color: '#AEBBD0', fontSize: 14, fontWeight: '700' },
  helperText: { color: '#75839B', fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { color: '#F3F6FC', fontSize: 17, fontWeight: '800' },
  sectionCount: { color: '#8391A9', fontSize: 12 },
  emptyCard: { borderWidth: 1, borderColor: '#25334B', borderStyle: 'dashed', borderRadius: 18, padding: 18, marginBottom: 24, backgroundColor: '#0D1525' },
  emptyTitle: { color: '#E8EDF7', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  emptyDescription: { color: '#8795AE', fontSize: 12, lineHeight: 18 },
  profileCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111A2D', borderWidth: 1, borderColor: '#2A3A58', borderRadius: 18, padding: 14, marginBottom: 24 },
  profileIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: '#1C3264', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  profileIconText: { color: '#86A5FF', fontSize: 19, fontWeight: '800' },
  profileInfo: { flex: 1 },
  profileName: { color: '#F2F5FB', fontSize: 14, fontWeight: '700', marginBottom: 3 },
  profileAddress: { color: '#A0ADC4', fontSize: 12 },
  profileMeta: { color: '#8198C7', fontSize: 10, marginTop: 4, fontWeight: '700' },
  profileBadge: { backgroundColor: '#1C2D3B', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5, marginLeft: 8 },
  profileBadgeText: { color: '#82C9AE', fontSize: 8, fontWeight: '800' },
  importCard: { backgroundColor: '#111A2D', borderRadius: 20, borderWidth: 1, borderColor: '#263653', padding: 18 },
  importDescription: { color: '#94A2BA', fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 14 },
  input: { minHeight: 104, borderRadius: 13, borderWidth: 1, borderColor: '#34445F', backgroundColor: '#0A1221', color: '#F4F7FC', fontSize: 13, padding: 13, marginBottom: 12 },
  errorText: { color: '#FF8D9A', fontSize: 12, marginBottom: 10, lineHeight: 18 },
  importButton: { height: 48, borderRadius: 14, backgroundColor: '#4D75F5', alignItems: 'center', justifyContent: 'center' },
  importButtonDisabled: { backgroundColor: '#34425D', opacity: 0.65 },
  importButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  privacyNote: { color: '#75839B', fontSize: 10, lineHeight: 15, marginTop: 12 },
  footer: { alignItems: 'center', marginTop: 28 },
  footerText: { color: '#65738B', fontSize: 11, fontWeight: '700' },
  footerSubtext: { color: '#4E5B72', fontSize: 10, marginTop: 4 },
});

export default App;
