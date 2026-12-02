import React, {useState, useCallback} from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  ScrollView,
  Alert,
  Vibration,
  Clipboard,
  Platform,
} from 'react-native';
// Text and TextInput come from the scaled wrappers so the user's chosen
// size reaches every literal in this file's StyleSheet. See ScaledText.js.
import {Text} from '../components/ScaledText';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme, FONT_SCALE} from '../context/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import {version as APP_VERSION} from '../../package.json';
import {useApp} from '../context/AppContext';
import GhostMeshSetupModal from '../components/GhostMeshSetupModal';
import {SettingsSection, SettingsRow, SettingsSwitchRow, SettingsRadioRow} from '../components/SettingsRows';
import {LockSetup, LockCheck} from '../components/AppLock';
import {useAppLock, bioName} from '../context/AppLockContext';
import * as AppLock from '../utils/app-lock';
import {MESH_SETUP_AVAILABLE, MESH_SETUP_UNAVAILABLE_REASON} from '../utils/capabilities';

// What the code uses (utils/crypto.js, utils/session-crypto.js). "Connection
// Type: P2P Direct" was dropped: a conversation can run over the mesh or a
// direct link, and the chat header already reports which one, per peer.
const SECURITY_INFO = [
  {label: 'Message encryption', value: 'AES-256-GCM'},
  {label: 'Key exchange', value: 'ECDH P-256'},
  {label: 'Hashing', value: 'SHA-256'},
];

// Settings pages, after AyuGram / exteraGram (MainPreferencesActivity): the
// main page is a header card and grouped category rows; each category is its
// own screen pushed on the stack ('SettingsPage', same component, with
// route.params.page), so it slides in and the back gesture works. The desktop
// app has the same layout (src/ui/settings-nav.js).
const GROUPS = ['Account', 'Privacy', 'Look', 'Network', 'Data'];
const PAGES = [
  {id: 'identity', group: 'Account', title: 'Identity', icon: 'user'},
  {id: 'security', group: 'Account', title: 'Security', icon: 'shield'},
  {id: 'lock', group: 'Privacy', title: 'App Lock', icon: 'lock'},
  {id: 'appearance', group: 'Look', title: 'Text Size', icon: 'text'},
  {id: 'network', group: 'Network', title: 'Network', icon: 'globe'},
  {id: 'data', group: 'Data', title: 'Your Data', icon: 'download'},
];

const sizeLabel = key =>
  key === 'extraLarge' ? 'Extra large' : key.charAt(0).toUpperCase() + key.slice(1);

export default function SettingsScreen({navigation, route}) {
  const {theme, fontSize, setFontSize} = useTheme();
  const insets = useSafeAreaInsets();
  const {identity, messages, wipeAll, ghostMesh, setGhostMesh, settings, updateSettings} = useApp();
  const [pubKeyCopied, setPubKeyCopied] = useState(false);
  const [showMeshSetup, setShowMeshSetup] = useState(false);
  const lock = useAppLock();
  // App Lock page: null | {mode: 'setup', kind} | {mode: 'check', then: 'off'|'change', kind}
  const [lockFlow, setLockFlow] = useState(null);

  // ── Handlers ──

  const handleCopyPublicKey = useCallback(() => {
    if (identity?.publicKeyHex) {
      Clipboard.setString(identity.publicKeyHex);
      setPubKeyCopied(true);
      Vibration.vibrate(15);
      setTimeout(() => setPubKeyCopied(false), 2000);
    }
  }, [identity]);

  const doExport = useCallback(() => {
    Vibration.vibrate(20);
    const allMessages = {};
    if (messages && typeof messages.forEach === 'function') {
      messages.forEach((msgs, roomId) => {
        allMessages[roomId] = msgs;
      });
    }
    const exportData = {
      displayName: identity?.name || 'Unknown',
      messages: allMessages,
      exportedAt: new Date().toISOString(),
    };
    Clipboard.setString(JSON.stringify(exportData));
    Alert.alert('Copied', 'Your chat history is on the clipboard. Paste it somewhere safe, then copy something else over it.');
  }, [identity, messages]);

  // The export is plain text on the shared clipboard, where other apps and
  // keyboards can read it. Say so before doing it.
  const handleExport = useCallback(() => {
    Alert.alert(
      'Copy Chat History?',
      'Every message is copied as unencrypted text to the clipboard, which other apps on this phone can read.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Copy', onPress: doExport},
      ],
    );
  }, [doExport]);

  const handleWipeAll = useCallback(() => {
    Alert.alert(
      'Wipe All Data',
      'This will permanently delete all messages, keys, and identity. This action cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Wipe Everything',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you absolutely sure?',
              'Last chance. All data will be permanently destroyed.',
              [
                {text: 'Cancel', style: 'cancel'},
                {
                  text: 'Confirm Wipe',
                  style: 'destructive',
                  onPress: async () => {
                    Vibration.vibrate([0, 100, 50, 100, 50, 200]);
                    // No navigation here: clearing the identity is what swaps
                    // the root navigator to Setup, and 'Setup' is not a route
                    // in this stack, so a reset to it was never handled.
                    const result = await wipeAll();
                    if (!result.ok) {
                      Alert.alert(
                        'Wipe incomplete',
                        `Could not remove: ${result.failed.join(', ')}. ` +
                          (Platform.OS === 'ios'
                            ? 'Delete the app and install it again to finish.'
                            : 'Clear the app data from Android settings to finish.'),
                      );
                    }
                  },
                },
              ],
            );
          },
        },
      ],
    );
  }, [wipeAll]);

  // ── Derived values ──

  const displayName = identity?.name || 'Anonymous';

  const truncatedFingerprint = identity?.fingerprint
    ? identity.fingerprint.length > 16
      ? identity.fingerprint.slice(0, 16) + '…'
      : identity.fingerprint
    : 'N/A';

  const truncatedPubKey = identity?.publicKeyHex
    ? identity.publicKeyHex.slice(0, 24) + '…' + identity.publicKeyHex.slice(-8)
    : 'N/A';

  const sizeKey = Object.keys(FONT_SCALE).find(k => FONT_SCALE[k] === fontSize);
  const meshLabel =
    ghostMesh.status === 'active' ? 'Active' :
    ghostMesh.status === 'configured' ? 'Configured' : 'Not configured';
  const meshTone =
    ghostMesh.status === 'active' ? theme.success :
    ghostMesh.status === 'configured' ? theme.warning : theme.textSecondary;

  // The current value of a page, on the right of its row on the main page.
  const pageValue = id =>
    id === 'appearance' ? (sizeKey ? sizeLabel(sizeKey) : `${fontSize} pt`) :
    id === 'network' ? (settings?.useGoogleStun === true ? 'Google STUN' : '') :
    id === 'lock' ? (lock.record ? (lock.record.kind === 'pin' ? 'PIN' : 'Pattern') : 'Off') :
    '';

  const open = id => navigation.push('SettingsPage', {page: id});
  const page = PAGES.find(p => p.id === route?.params?.page) || null;

  // ── Pages ──

  const mainPage = (
    <>
      {identity && (
        <Pressable
          onPress={() => open('identity')}
          android_ripple={{color: 'rgba(255,255,255,0.06)'}}
          accessibilityRole="button"
          accessibilityLabel={`${displayName}, identity`}
          style={[styles.profile, {backgroundColor: theme.bgSecondary}]}>
          <View style={[styles.avatar, {backgroundColor: theme.accent}]}>
            <Text style={[styles.avatarLetter, {color: theme.onAccent}]}>
              {displayName.charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text style={[styles.displayName, {color: theme.text}]} numberOfLines={1}>{displayName}</Text>
          <Text style={[styles.fingerprint, {color: theme.textSecondary}]}>{truncatedFingerprint}</Text>
        </Pressable>
      )}

      {GROUPS.map(group => (
        <SettingsSection key={group} title={group}>
          {PAGES.filter(p => p.group === group).map(p => (
            <SettingsRow
              key={p.id}
              icon={p.icon}
              title={p.title}
              value={pageValue(p.id)}
              onPress={() => open(p.id)}
            />
          ))}
        </SettingsSection>
      ))}

      <View style={styles.footer}>
        {/* Read from package.json; this said v2.0 on a 0.0.x build. */}
        <Text style={[styles.footerText, {color: theme.textSecondary}]}>
          GhostLink {APP_VERSION}
        </Text>
      </View>
    </>
  );

  const identityPage = (
    <SettingsSection title="Identity" footer="Tap the key to copy it in full.">
      <SettingsRow title="Name" value={displayName} valueColor={theme.text} />
      <SettingsRow title="Fingerprint" subtitle={truncatedFingerprint} mono />
      {/* Public key — tap to copy */}
      <SettingsRow
        title="Public key"
        subtitle={truncatedPubKey}
        mono
        value={pubKeyCopied ? 'Copied' : 'Copy'}
        onPress={handleCopyPublicKey}
        accessibilityLabel="Public key"
        accessibilityHint="Copies the full key"
      />
    </SettingsSection>
  );

  const securityPage = (
    <SettingsSection
      title="Encryption"
      footer="Each chat's header shows whether that conversation runs over the mesh or a direct link.">
      {SECURITY_INFO.map(item => (
        <SettingsRow key={item.label} title={item.label} value={item.value} />
      ))}
    </SettingsSection>
  );

  const appearancePage = (
    <SettingsSection title="Text Size" footer="Applies everywhere, including your conversations.">
      {/* Plain sizes: Text already applies the scale, so each label is shown
          at the size it picks divided back down to the design base. */}
      {Object.entries(FONT_SCALE).map(([key, size]) => (
        <SettingsRadioRow
          key={key}
          title={sizeLabel(key)}
          selected={fontSize === size}
          onPress={() => {
            Vibration.vibrate(10);
            setFontSize(size);
          }}
          accessibilityLabel={`Text size ${sizeLabel(key)}`}
          titleStyle={{fontSize: (16 * size) / fontSize}}
        />
      ))}
    </SettingsSection>
  );

  const networkPage = (
    <>
      <SettingsSection
        title="Connections"
        footer="Off by default. Google's STUN server helps calls and direct connections reach you across NAT — but Google will see your IP address. With it off, direct connections work on the same network only.">
        <SettingsSwitchRow
          title="Use Google's STUN server"
          value={settings?.useGoogleStun === true}
          onValueChange={v => {
            Vibration.vibrate(10);
            updateSettings({useGoogleStun: v});
          }}
        />
      </SettingsSection>

      <SettingsSection
        title="Ghost Mesh (Advanced)"
        footer={
          (!MESH_SETUP_AVAILABLE ? `${MESH_SETUP_UNAVAILABLE_REASON}. ` : '') +
          'On mobile, Ghost Mesh operates in Web Client mode — it derives your Yggdrasil identity for peer discovery but uses WebRTC for transport. Full direct TCP mesh connections require the desktop Electron app.'
        }>
        {ghostMesh.address ? (
          <SettingsSwitchRow
            title="Ghost Mesh (Yggdrasil)"
            subtitle={`Address: ${ghostMesh.address}`}
            value={ghostMesh.enabled}
            accessibilityLabel="Ghost Mesh"
            onValueChange={v => {
              Vibration.vibrate(10);
              setGhostMesh({
                enabled: v,
                status: v ? 'active' : 'configured',
              });
            }}
          />
        ) : (
          <SettingsRow
            title="Ghost Mesh (Yggdrasil)"
            subtitle="Direct peer-to-peer transport over Yggdrasil mesh network."
            value={meshLabel}
            valueColor={meshTone}
          />
        )}
        {ghostMesh.address ? (
          <SettingsRow title="Status" value={meshLabel} valueColor={meshTone} />
        ) : null}
        {/*
          Disabled, not hidden. "Verify & Continue" inside this modal calls
          CryptoService.deriveLegacyYggdrasilIP(), which reaches for
          react-native-quick-crypto — absent from this build, and stood in
          for by a Proxy that throws on any access so it cannot return wrong
          bytes. Opening this is a crash the user can trigger from Settings.
          See utils/capabilities.js.
        */}
        <SettingsRow
          icon="settings"
          accent
          title={ghostMesh.address ? 'Reconfigure' : 'Configure'}
          disabled={!MESH_SETUP_AVAILABLE}
          accessibilityLabel={
            MESH_SETUP_AVAILABLE
              ? (ghostMesh.address ? 'Reconfigure Ghost Mesh' : 'Configure Ghost Mesh')
              : MESH_SETUP_UNAVAILABLE_REASON
          }
          onPress={() => {
            if (!MESH_SETUP_AVAILABLE) return;
            setShowMeshSetup(true);
          }}
        />
      </SettingsSection>
    </>
  );

  const dataPage = (
    <>
      <SettingsSection
        title="Your Data"
        footer="Copy Chat History puts every message on the clipboard as plain text, where other apps can read it.">
        <SettingsRow icon="copy" title="Copy Chat History" onPress={handleExport} />
        <SettingsRow
          icon="lock"
          title="Back Up Identity"
          onPress={() => {
            Vibration.vibrate(15);
            navigation.navigate('Recovery');
          }}
        />
      </SettingsSection>

      {/* ── Destructive Wipe ── */}
      <SettingsSection footer="Deletes all messages, keys and your identity from this phone. It cannot be undone.">
        <SettingsRow icon="trash" danger title="Wipe All Data" onPress={handleWipeAll} />
      </SettingsSection>
    </>
  );

  const kindName = k => (k === 'pin' ? 'PIN' : 'pattern');
  const LOCK_HONEST =
    "App Lock covers GhostLink when it opens and after the time you choose in the background. It is not encryption: it does not change how your messages are stored.";
  const autoLabel = m => (m === 0 ? 'Only when GhostLink starts' : m === 60 ? 'After 1 hour away' : `After ${m} min away`);
  const bioWord = lock.bioKind ? bioName(lock.bioKind) : null;
  const lockPage = (() => {
    const r = lock.record;
    if (lockFlow?.mode === 'setup') {
      return (
        <SettingsSection>
          <LockSetup
            kind={lockFlow.kind}
            onCancel={() => setLockFlow(null)}
            onDone={async secret => {
              const rec = AppLock.create(lockFlow.kind, secret, {
                autoLockMin: r ? r.autoLockMin : AppLock.DEFAULT_AUTO_LOCK,
                bioToken: r?.bioToken || null,
              });
              await lock.save(rec);
              setLockFlow(null);
              Alert.alert(r ? `${kindName(rec.kind) === 'PIN' ? 'PIN' : 'Pattern'} changed` : 'App Lock is on', `GhostLink will ask for your ${kindName(rec.kind)}.`);
            }}
          />
        </SettingsSection>
      );
    }
    if (lockFlow?.mode === 'check' && r) {
      return (
        <SettingsSection>
          <LockCheck
            record={r}
            onRecord={lock.save}
            title={`Enter your current ${kindName(r.kind)}`}
            onPass={async () => {
              if (lockFlow.then === 'off') {
                await AppLock.disableBiometrics();
                await lock.save(null);
                setLockFlow(null);
              } else {
                setLockFlow({mode: 'setup', kind: lockFlow.kind});
              }
            }}>
            <SettingsRow title="Cancel" onPress={() => setLockFlow(null)} />
          </LockCheck>
        </SettingsSection>
      );
    }
    if (!r) {
      return (
        <SettingsSection
          title="App Lock"
          footer={(bioWord ? `After you set a PIN or pattern, you can also unlock with your ${bioWord}. ` : '') + LOCK_HONEST}>
          <SettingsRow icon="lock" title="Set a PIN" onPress={() => setLockFlow({mode: 'setup', kind: 'pin'})} />
          <SettingsRow icon="pattern" title="Set a pattern" onPress={() => setLockFlow({mode: 'setup', kind: 'pattern'})} />
        </SettingsSection>
      );
    }
    const other = r.kind === 'pin' ? 'pattern' : 'pin';
    return (
      <>
        <SettingsSection title="App Lock">
          <SettingsRow icon="lock" title="Locked with" value={r.kind === 'pin' ? 'PIN' : 'Pattern'} />
          <SettingsRow icon="lock" accent title="Lock now" onPress={lock.lockNow} />
          <SettingsRow icon={r.kind === 'pin' ? 'lock' : 'pattern'} title={`Change ${kindName(r.kind)}`} onPress={() => setLockFlow({mode: 'check', then: 'change', kind: r.kind})} />
          <SettingsRow icon={other === 'pin' ? 'lock' : 'pattern'} title={`Use a ${kindName(other)} instead`} onPress={() => setLockFlow({mode: 'check', then: 'change', kind: other})} />
        </SettingsSection>
        <SettingsSection title="Auto-lock">
          {AppLock.AUTO_LOCK_CHOICES.map(m => (
            <SettingsRadioRow key={m} title={autoLabel(m)} selected={r.autoLockMin === m} onPress={() => lock.save({...r, autoLockMin: m})} />
          ))}
        </SettingsSection>
        <SettingsSection
          footer={
            bioWord
              ? `Your phone does the ${bioWord} check and hands GhostLink a yes or no; GhostLink never sees your face or fingerprint. Your ${kindName(r.kind)} still works when it does not.`
              : 'This phone has no face or fingerprint unlock set up, or it is not strong enough for apps to use.'
          }>
          {bioWord ? (
            <SettingsSwitchRow
              title={`Unlock with ${bioWord}`}
              value={!!r.bioToken}
              onValueChange={async on => {
                if (!on) {
                  await AppLock.disableBiometrics();
                  await lock.save({...r, bioToken: null});
                  return;
                }
                const token = await AppLock.enrollBiometrics().catch(() => null);
                if (token) await lock.save({...r, bioToken: token});
                else Alert.alert('Not turned on', `The ${bioWord} check did not complete.`);
              }}
            />
          ) : (
            <SettingsRow title="Unlock with face or fingerprint" subtitle="Not available on this phone" />
          )}
        </SettingsSection>
        <SettingsSection footer={LOCK_HONEST}>
          <SettingsRow icon="close" danger title="Turn off App Lock" onPress={() => setLockFlow({mode: 'check', then: 'off', kind: r.kind})} />
        </SettingsSection>
      </>
    );
  })();

  const content = {
    lock: lockPage,
    identity: identityPage,
    security: securityPage,
    appearance: appearancePage,
    network: networkPage,
    data: dataPage,
  };

  return (
    <View style={[styles.container, {backgroundColor: theme.bg}]}>
      <ScreenHeader title={page ? page.title : 'Settings'} onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={[styles.scroll, {paddingBottom: insets.bottom + 32}]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {page ? content[page.id] : mainPage}
      </ScrollView>

      {/* Ghost Mesh Setup Modal */}
      <GhostMeshSetupModal
        visible={MESH_SETUP_AVAILABLE && showMeshSetup}
        onClose={() => setShowMeshSetup(false)}
        onComplete={({address, publicKeyHex}) => {
          setGhostMesh({
            enabled: true,
            address,
            publicKeyHex,
            status: 'active',
          });
          setShowMeshSetup(false);
          Alert.alert('Ghost Mesh Configured', 'Your Yggdrasil identity has been saved and Ghost Mesh is now active.');
        }}
      />
    </View>
  );
}

// ─── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    padding: 12,
    paddingTop: 16,
  },

  /* Main page header: avatar, name, fingerprint (AyuGram's HeaderSettingsCell) */
  profile: {
    alignItems: 'center',
    borderRadius: 14,
    overflow: 'hidden',
    paddingTop: 22,
    paddingBottom: 20,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarLetter: {
    fontSize: 32,
    fontWeight: '700',
  },
  displayName: {
    fontSize: 22,
    fontWeight: '600',
    marginBottom: 4,
  },
  fingerprint: {
    fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 1,
  },

  /* Footer */
  footer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  footerText: {
    fontSize: 13,
  },
});
