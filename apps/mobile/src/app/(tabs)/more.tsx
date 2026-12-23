import {
  Button,
  ButtonText,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { supabase } from '../../lib/supabase';
import { signOut } from '../../services/auth';

export default function MoreScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    if (!supabase) return;
    const result = await signOut(supabase);
    if (result.error) setError(result.error.message);
  }

  return (
    <FormScrollView
      contentContainerStyle={{ padding: 24, alignItems: 'center' }}
    >
      <View style={styles.content}>
        <Text style={styles.email}>Signed in as {session?.user.email}</Text>
        <Button tone="secondary" onPress={() => router.push('/voice-notes')}>
          <ButtonText>Voice notes</ButtonText>
        </Button>
        <Button tone="secondary" onPress={() => router.push('/validation')}>
          <ButtonText>Test the app</ButtonText>
        </Button>
        <Button tone="secondary" onPress={() => router.push('/ai-settings')}>
          <ButtonText>Optional AI</ButtonText>
        </Button>
        <Button tone="secondary" onPress={() => router.push('/references')}>
          <ButtonText>Private References</ButtonText>
        </Button>
        <Button tone="secondary" onPress={() => router.push('/knowledge')}>
          <ButtonText>Knowledge</ButtonText>
        </Button>
        <Button
          accessibilityLabel="Search Garage"
          onPress={() => router.push('/search')}
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryButtonText}>
            Search Garage
          </ButtonText>
        </Button>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button
          tone="secondary"
          accessibilityLabel="Open notification settings"
          onPress={() => router.push('/notifications')}
        >
          <ButtonText>Notifications</ButtonText>
        </Button>
        <Button
          accessibilityLabel="Open Garage Inbox"
          onPress={() => router.push('/inbox')}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <ButtonText style={styles.buttonText}>Garage Inbox</ButtonText>
        </Button>
        <Button
          accessibilityLabel="Open account settings"
          onPress={() => router.push('/account')}
          style={({ pressed }) => [
            styles.secondaryButton,
            pressed && styles.pressed,
          ]}
        >
          <ButtonText style={styles.secondaryButtonText}>
            Account settings
          </ButtonText>
        </Button>
        <Button
          accessibilityLabel="Open developer controls"
          onPress={() => router.push('/developer')}
          style={({ pressed }) => [
            styles.secondaryButton,
            pressed && styles.pressed,
          ]}
        >
          <ButtonText style={styles.secondaryButtonText}>
            Developer controls
          </ButtonText>
        </Button>
        <Button
          accessibilityLabel="Sign out"
          onPress={() => void handleSignOut()}
          style={({ pressed }) => [
            styles.secondaryButton,
            pressed && styles.pressed,
          ]}
        >
          <ButtonText style={styles.secondaryButtonText}>Sign out</ButtonText>
        </Button>
      </View>
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    backgroundColor: tokens.colors.text,
    borderRadius: tokens.radius,
    justifyContent: 'center',
    marginBottom: 12,
    minHeight: 48,
  },
  buttonText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  content: {
    gap: 12,
    maxWidth: 480,
    width: '100%',
  },
  email: {
    color: tokens.colors.muted,
    marginBottom: 16,
    textAlign: 'center',
  },
  error: {
    color: '#b91c1c',
    marginBottom: 12,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    justifyContent: 'center',
    marginBottom: 24,
    minHeight: 48,
  },
  secondaryButtonText: {
    color: tokens.colors.text,
    fontWeight: '700',
  },
});
