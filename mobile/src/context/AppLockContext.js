/**
 * GhostLink Mobile — the app lock gate. Covers the app with the lock screen at
 * launch and after the chosen time in the background, and gives Settings the
 * record to change. Until the keychain has been read, the app is covered (no
 * flash of a chat before the lock appears).
 */
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {AppState, View, StyleSheet, Pressable, Alert, Platform} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Text} from '../components/ScaledText';
import Icon from '../components/Icon';
import {LockCheck} from '../components/AppLock';
import {useApp} from './AppContext';
import {useTheme} from './ThemeContext';
import * as AppLock from '../utils/app-lock';

const LockContext = createContext(null);

export function bioName(kind) {
  return kind === 'face' ? 'face' : kind === 'iris' ? 'iris' : 'fingerprint';
}

export function AppLockProvider({children}) {
  const {theme} = useTheme();
  const insets = useSafeAreaInsets();
  const {identity, wipeAll} = useApp();
  const [record, setRecord] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState(true);
  const [bioKind, setBioKind] = useState(null);
  const leftAt = useRef(0);

  useEffect(() => {
    let stop = false;
    (async () => {
      const [r, kind] = await Promise.all([AppLock.load(), AppLock.biometryKind()]);
      if (stop) return;
      setRecord(r);
      setLocked(!!r);
      setBioKind(kind);
      setLoaded(true);
    })();
    return () => { stop = true; };
  }, []);

  const save = useCallback(async (r) => {
    setRecord(r);
    try { await AppLock.save(r); } catch (e) { console.warn('[AppLock] could not save:', e?.message); }
  }, []);

  // A wiped identity takes its lock with it. Only on the change from an
  // identity to none: at launch the identity is still loading, and treating
  // that as "gone" would drop the lock every time the app starts.
  const hadIdentity = useRef(false);
  useEffect(() => {
    if (identity) { hadIdentity.current = true; return; }
    if (hadIdentity.current) {
      hadIdentity.current = false;
      save(null);
      setLocked(false);
    }
  }, [identity, save]);

  // Auto-lock: the time spent in the background, as Telegram counts it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background' || s === 'inactive') { if (!leftAt.current) leftAt.current = Date.now(); return; }
      if (s === 'active') {
        if (record && AppLock.shouldAutoLock(record, leftAt.current)) setLocked(true);
        leftAt.current = 0;
      }
    });
    return () => sub.remove();
  }, [record]);

  const bioLabel = record?.bioToken && bioKind ? `Use ${bioName(bioKind)}` : null;
  const unlockWithBio = useCallback(async () => {
    if (await AppLock.unlockWithBiometrics(record)) setLocked(false);
  }, [record]);

  // Offer face / fingerprint straight away when the lock appears.
  useEffect(() => {
    if (locked && loaded && bioLabel && !AppLock.waitMs(record)) unlockWithBio();
  }, [locked, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const forgot = () => {
    Alert.alert(
      `Forgot your ${record.kind === 'pin' ? 'PIN' : 'pattern'}?`,
      "The only way back in is to delete GhostLink's data on this phone, then restore your identity from your 12-word recovery phrase. Messages kept only on this phone will be lost.",
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Delete and start over', style: 'destructive', onPress: async () => {
          const res = await wipeAll();
          await save(null);
          setLocked(false);
          if (!res?.ok) {
            Alert.alert('Wipe incomplete', Platform.OS === 'ios'
              ? 'Delete the app and install it again to finish.'
              : 'Clear the app data from Android settings to finish.');
          }
        }},
      ],
    );
  };

  const value = useMemo(() => ({
    record, save, bioKind, lockNow: () => record && setLocked(true),
  }), [record, save, bioKind]);

  const covered = !loaded || (locked && !!record);
  return (
    <LockContext.Provider value={value}>
      {children}
      {covered ? (
        <View
          style={[StyleSheet.absoluteFill, styles.cover, {backgroundColor: theme.bg, paddingTop: insets.top, paddingBottom: insets.bottom}]}
          accessibilityViewIsModal
          importantForAccessibility="yes">
          {loaded && record ? (
            <>
              <Icon name="lock" size={40} color={theme.accent} />
              <LockCheck record={record} onRecord={save} onPass={() => setLocked(false)} bioLabel={bioLabel} onBio={unlockWithBio}>
                <Pressable onPress={forgot} accessibilityRole="button" style={styles.forgot}>
                  <Text style={{color: theme.textSecondary, fontSize: 14}}>
                    Forgot your {record.kind === 'pin' ? 'PIN' : 'pattern'}?
                  </Text>
                </Pressable>
              </LockCheck>
            </>
          ) : null}
        </View>
      ) : null}
    </LockContext.Provider>
  );
}

export function useAppLock() {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useAppLock must be used inside <AppLockProvider>');
  return ctx;
}

const styles = StyleSheet.create({
  cover: {zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center'},
  forgot: {padding: 10, minHeight: 44, justifyContent: 'center'},
});
