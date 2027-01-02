import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { subscriptionManager, type SubscriptionSource, type SubscriptionSnapshot } from '../../modules/vlesshub-vpn/src';

const dateLabel = (value: number | null) => value ? new Date(value).toLocaleString() : 'Ещё не обновлялся';

export default function SubscriptionManagerScreen() {
  const [sources, setSources] = useState<SubscriptionSource[]>([]);
  const [snapshots, setSnapshots] = useState<SubscriptionSnapshot[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameUrl, setRenameUrl] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [nextSources, nextSnapshots] = await Promise.all([
        subscriptionManager.listSources(), subscriptionManager.listSnapshots()
      ]);
      setSources(nextSources);
      setSnapshots(nextSnapshots);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать каталог');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const add = async () => {
    if (!name.trim() || !url.trim()) { setError('Укажите название и HTTPS URL.'); return; }
    setBusy(true);
    try {
      await subscriptionManager.addSource(name.trim(), url.trim());
      setName(''); setUrl('');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось добавить источник'); }
    finally { setBusy(false); }
  };

  const sync = async (id: string) => {
    setBusy(true);
    try {
      await subscriptionManager.syncSource(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка синхронизации');
      await refresh();
    } finally { setBusy(false); }
  };

  const remove = (source: SubscriptionSource) => Alert.alert(
    'Удалить источник?',
    'Источник и локальные снимки будут удалены.',
    [{ text: 'Отмена', style: 'cancel' }, { text: 'Удалить', style: 'destructive', onPress: async () => {
      setBusy(true);
      try { await subscriptionManager.deleteSource(source.id); await refresh(); }
      catch (e) { setError(e instanceof Error ? e.message : 'Не удалось удалить источник'); }
      finally { setBusy(false); }
    }}]
  );

  const rename = async (id: string) => {
    setBusy(true);
    try { await subscriptionManager.updateSource(id, renameValue, renameUrl); setRenameId(null); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось переименовать источник'); }
    finally { setBusy(false); }
  };

  const showHistory = async (id: string) => {
    setExpanded(expanded === id ? null : id);
    try { setSnapshots(await subscriptionManager.listSnapshots(id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось загрузить историю'); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Менеджер подписок</Text>
      <Text style={styles.subtitle}>Загрузка и архивирование пользовательских текстовых источников. Содержимое не интерпретируется.</Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Добавить источник</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Название источника" placeholderTextColor="#71809A" style={styles.input} />
        <TextInput value={url} onChangeText={setUrl} placeholder="https://example.org/list.txt" placeholderTextColor="#71809A" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} />
        <TouchableOpacity disabled={busy} onPress={add} style={styles.primary}><Text style={styles.buttonText}>Добавить</Text></TouchableOpacity>
        <TouchableOpacity disabled={busy} onPress={async () => { setBusy(true); try { await subscriptionManager.syncNow(); } finally { setBusy(false); } }} style={styles.secondary}>
          <Text style={styles.secondaryText}>Запустить синхронизацию всех источников</Text>
        </TouchableOpacity>
        <Text style={styles.note}>Автоматическое обновление выполняется WorkManager примерно каждые 6 часов при наличии сети. Android может сдвигать время запуска.</Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.heading}><Text style={styles.cardTitle}>Источники</Text><Text style={styles.count}>{sources.length}</Text></View>
      {sources.length === 0 ? <View style={styles.card}><Text style={styles.note}>Источников пока нет. Добавьте HTTPS URL выше.</Text></View> : null}

      {sources.map(source => (
        <View key={source.id} style={styles.card}>
          {renameId === source.id ? (
            <View>
              <TextInput value={renameValue} onChangeText={setRenameValue} style={styles.input} placeholder="Новое название" placeholderTextColor="#71809A" />
              <TextInput value={renameUrl} onChangeText={setRenameUrl} style={styles.input} placeholder="Новый HTTPS URL" placeholderTextColor="#71809A" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
              <View style={styles.actions}>
                <TouchableOpacity onPress={() => void rename(source.id)} style={styles.mini}><Text style={styles.secondaryText}>Сохранить</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => setRenameId(null)} style={styles.mini}><Text style={styles.secondaryText}>Отмена</Text></TouchableOpacity>
              </View>
            </View>
          ) : <Text style={styles.sourceName}>{source.name}</Text>}
          <Text style={styles.url} numberOfLines={2}>{source.url}</Text>
          <Text style={styles.meta}>Последняя синхронизация: {dateLabel(source.lastSyncAt)}</Text>
          {source.lastSha256 ? <Text style={styles.hash}>SHA-256: {source.lastSha256}</Text> : null}
          {source.lastError ? <Text style={styles.error}>Ошибка: {source.lastError}</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity disabled={busy} onPress={() => void sync(source.id)} style={styles.mini}><Text style={styles.secondaryText}>Обновить</Text></TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => { setRenameId(source.id); setRenameValue(source.name); setRenameUrl(source.url); }} style={styles.mini}><Text style={styles.secondaryText}>Переименовать</Text></TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => void showHistory(source.id)} style={styles.mini}><Text style={styles.secondaryText}>История</Text></TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => remove(source)} style={styles.danger}><Text style={styles.dangerText}>Удалить</Text></TouchableOpacity>
          </View>
          {expanded === source.id ? (
            <View style={styles.history}>
              <Text style={styles.historyTitle}>История снимков ({snapshots.length})</Text>
              {snapshots.length === 0 ? <Text style={styles.note}>Снимков пока нет.</Text> : snapshots.map(item => (
                <View key={item.fileName} style={styles.snapshot}>
                  <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString()}</Text>
                  <Text style={styles.hash}>SHA-256: {item.sha256}</Text>
                  <Text style={styles.meta}>Размер: {item.sizeBytes.toLocaleString()} байт</Text>
                  <Text style={styles.meta}>Файл: {item.fileName}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ))}
      {busy ? <ActivityIndicator color="#86A5FF" style={{ margin: 16 }} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingBottom: 30 },
  title: { color: '#FFF', fontSize: 24, fontWeight: '800', marginBottom: 7 },
  subtitle: { color: '#94A2BA', fontSize: 12, lineHeight: 18, marginBottom: 18 },
  card: { backgroundColor: '#111A2D', borderWidth: 1, borderColor: '#263653', borderRadius: 17, padding: 15, marginBottom: 12 },
  cardTitle: { color: '#F3F6FC', fontSize: 16, fontWeight: '800' },
  input: { color: '#F4F7FC', backgroundColor: '#0A1221', borderWidth: 1, borderColor: '#34445F', borderRadius: 10, padding: 11, marginTop: 10, fontSize: 12 },
  primary: { backgroundColor: '#4D75F5', padding: 13, borderRadius: 11, alignItems: 'center', marginTop: 12 },
  buttonText: { color: '#FFF', fontWeight: '800' },
  secondary: { backgroundColor: '#1C2D4B', padding: 12, borderRadius: 10, alignItems: 'center', marginTop: 9 },
  secondaryText: { color: '#B9CCFF', fontSize: 11, fontWeight: '700' },
  note: { color: '#8190AB', fontSize: 11, lineHeight: 16, marginTop: 10 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 12 },
  count: { color: '#94A2BA' },
  sourceName: { color: '#F3F6FC', fontSize: 15, fontWeight: '800' },
  url: { color: '#94A2BA', fontSize: 10, marginTop: 6 },
  meta: { color: '#9AA8BF', fontSize: 10, marginTop: 7 },
  hash: { color: '#8198C7', fontSize: 9, marginTop: 5 },
  error: { color: '#FF8D9A', fontSize: 11, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  mini: { backgroundColor: '#1C2D4B', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  danger: { backgroundColor: '#352532', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  dangerText: { color: '#F0A5B0', fontSize: 11, fontWeight: '700' },
  history: { borderTopWidth: 1, borderTopColor: '#263653', marginTop: 12, paddingTop: 12 },
  historyTitle: { color: '#E7EDF8', fontWeight: '800', fontSize: 12 },
  snapshot: { borderBottomWidth: 1, borderBottomColor: '#263653', paddingVertical: 9 },
});
