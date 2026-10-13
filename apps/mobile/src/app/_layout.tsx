import { Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { FeatureFlagProvider } from '../features/FeatureFlagProvider';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  return (
    <AuthProvider>
      <FeatureFlagProvider>
        <RootNavigator />
      </FeatureFlagProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { loading, session } = useAuth();

  if (loading) {
    return (
      <View accessibilityLabel="Loading account" style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="recover-account" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session)}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="account"
          options={{ headerShown: true, title: 'Account' }}
        />
        <Stack.Screen
          name="quick-add"
          options={{
            headerShown: true,
            presentation: 'modal',
            title: 'Quick Add',
          }}
        />
        <Stack.Screen
          name="inbox"
          options={{ headerShown: true, title: 'Garage Inbox' }}
        />
        <Stack.Screen
          name="issues/new"
          options={{ headerShown: true, title: 'Record Issue' }}
        />
        <Stack.Screen
          name="issues/[issueId]"
          options={{ headerShown: true, title: 'Issue' }}
        />
        <Stack.Screen
          name="tasks/new"
          options={{ headerShown: true, title: 'Create Task' }}
        />
        <Stack.Screen
          name="tasks/[taskId]"
          options={{ headerShown: true, title: 'Task' }}
        />
        <Stack.Screen
          name="work-plans/new"
          options={{ headerShown: true, title: 'Create Work Plan' }}
        />
        <Stack.Screen
          name="work-plans/[workPlanId]"
          options={{ headerShown: true, title: 'Work Plan' }}
        />
        <Stack.Screen
          name="work-plans/[workPlanId]/work-mode"
          options={{ headerShown: true, title: 'Work Mode' }}
        />
        <Stack.Screen
          name="parts/new"
          options={{ headerShown: true, title: 'Add Part' }}
        />
        <Stack.Screen
          name="parts/[vehiclePartId]"
          options={{ headerShown: true, title: 'Part' }}
        />
        <Stack.Screen
          name="developer"
          options={{ headerShown: true, title: 'Developer' }}
        />
        <Stack.Screen
          name="vehicles/new"
          options={{ headerShown: true, title: 'Add Vehicle' }}
        />
        <Stack.Screen
          name="vehicles/[vehicleId]/index"
          options={{ headerShown: true, title: 'Vehicle Overview' }}
        />
        <Stack.Screen
          name="vehicles/[vehicleId]/configuration"
          options={{ headerShown: true, title: 'Current Configuration' }}
        />
      </Stack.Protected>
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
});
