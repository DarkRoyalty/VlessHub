import React, { useState } from 'react';
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
} from 'react-native';

const App = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [statusText, setStatusText] = useState('Готов к подключению');

  const handlePress = async () => {
    if (isConnected) {
      setIsConnected(false);
      setStatusText('Готов к подключению');
    } else {
      setIsLoading(true);
      setStatusText('🔄 Подключение...');
      
      // Имитация подключения (потом заменим на реальный VPN)
      setTimeout(() => {
        setIsLoading(false);
        setIsConnected(true);
        setStatusText('✅ Подключено');
      }, 1500);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a2e" />
      
      <Text style={styles.title}>One Button VPN</Text>
      
      <Text style={styles.statusText}>{statusText}</Text>
      
      <TouchableOpacity
        style={[
          styles.button,
          isConnected ? styles.buttonConnected : styles.buttonDisconnected,
          isLoading && styles.buttonLoading,
        ]}
        onPress={handlePress}
        disabled={isLoading}
        activeOpacity={0.8}
      >
        {isLoading ? (
          <ActivityIndicator size="large" color="#ffffff" />
        ) : (
          <Text style={styles.buttonText}>
            {isConnected ? 'ОТКЛЮЧИТЬСЯ' : 'ПОДКЛЮЧИТЬСЯ'}
          </Text>
        )}
      </TouchableOpacity>
      
      <Text style={styles.footer}>
        🔒 Ваше подключение защищено
      </Text>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1a1a2e',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#ffffff',
    marginBottom: 40,
  },
  statusText: {
    fontSize: 18,
    color: '#aaaaaa',
    marginBottom: 50,
    textAlign: 'center',
  },
  button: {
    width: 180,
    height: 180,
    borderRadius: 90,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  buttonDisconnected: {
    backgroundColor: '#4CAF50',
  },
  buttonConnected: {
    backgroundColor: '#F44336',
  },
  buttonLoading: {
    backgroundColor: '#666666',
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: 'bold',
  },
  footer: {
    position: 'absolute',
    bottom: 30,
    fontSize: 14,
    color: '#666666',
  },
});

export default App;