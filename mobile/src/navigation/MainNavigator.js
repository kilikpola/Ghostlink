/**
 * GhostLink Mobile — Main Stack Navigator
 *
 * Conditional rendering: no identity -> Setup screen, else -> main stack.
 * Main stack: ChatList (home), Chat, Call, Settings (+ SettingsPage), Recovery.
 * Dark theme throughout, no default headers, slide-from-right transitions.
 */

import React from 'react';
import {createNativeStackNavigator} from '@react-navigation/native-stack';

import {useApp} from '../context/AppContext';

// Screens
import SetupScreen from '../screens/SetupScreen';
import RestoreIdentityScreen from '../screens/RestoreIdentityScreen';
import ChatListScreen from '../screens/ChatListScreen';
import ChatScreen from '../screens/ChatScreen';
import CallScreen from '../screens/CallScreen';
import SettingsScreen from '../screens/SettingsScreen';
import QRScannerScreen from '../screens/QRScannerScreen';
import RecoveryScreen from '../screens/RecoveryScreen';

const AuthStack = createNativeStackNavigator();
const MainStack = createNativeStackNavigator();

// ─── Shared Screen Options ──────────────────────────────────

const SHARED_OPTIONS = {
  headerShown: false,
  animation: 'slide_from_right',
  gestureEnabled: true,
  gestureDirection: 'horizontal',
  animationDuration: 250,
};

// ─── Auth Flow (no identity) ─────────────────────────────────

function AuthNavigator() {
  return (
    <AuthStack.Navigator screenOptions={SHARED_OPTIONS}>
      <AuthStack.Screen name="Setup" component={SetupScreen} />
      {/* Reached from Setup's "I already have an identity". */}
      <AuthStack.Screen name="RestoreIdentity" component={RestoreIdentityScreen} />
    </AuthStack.Navigator>
  );
}

// ─── Main Flow (identity established) ────────────────────────

function MainNavigator() {
  return (
    <MainStack.Navigator screenOptions={SHARED_OPTIONS}>
      <MainStack.Screen name="ChatList" component={ChatListScreen} />
      <MainStack.Screen name="Chat" component={ChatScreen} />
      <MainStack.Screen
        name="Call"
        component={CallScreen}
        options={{
          animation: 'slide_from_bottom',
          presentation: 'fullScreenModal',
          gestureDirection: 'vertical',
        }}
      />
      <MainStack.Screen
        name="QRScanner"
        component={QRScannerScreen}
        options={{presentation: 'modal'}}
      />
      <MainStack.Screen name="Settings" component={SettingsScreen} />
      {/* One settings category (route.params.page), pushed from Settings. */}
      <MainStack.Screen name="SettingsPage" component={SettingsScreen} />
      <MainStack.Screen name="Recovery" component={RecoveryScreen} />
    </MainStack.Navigator>
  );
}

// ─── Root Switch ─────────────────────────────────────────────

function RootNavigator() {
  const {identity} = useApp();

  if (!identity) {
    return <AuthNavigator />;
  }

  return <MainNavigator />;
}

export default RootNavigator;
