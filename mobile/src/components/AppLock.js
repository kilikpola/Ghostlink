/**
 * GhostLink Mobile — the lock screen and the PIN / pattern pads. The rules and
 * storage are in utils/app-lock(-core).js; the gate that shows the lock is in
 * context/AppLockContext.js.
 */
import React, {useEffect, useRef, useState} from 'react';
import {View, Pressable, StyleSheet, Vibration} from 'react-native';
import Svg, {Polyline} from 'react-native-svg';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import {runOnJS} from 'react-native-reanimated';
import {Text} from './ScaledText';
import Icon from './Icon';
import {useTheme} from '../context/ThemeContext';
import * as AppLock from '../utils/app-lock';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'];

/** A keypad and a row of dots, one per digit typed. */
export function PinPad({onSubmit, disabled, label}) {
  const {theme} = useTheme();
  const [pin, setPin] = useState('');
  const press = (k) => {
    if (disabled) return;
    Vibration.vibrate(8);
    if (k === 'back') return setPin((p) => p.slice(0, -1));
    if (k === 'ok') {
      if (pin) { onSubmit(pin); setPin(''); }
      return;
    }
    setPin((p) => (p + k).slice(0, AppLock.PIN_MAX));
  };
  return (
    <View style={styles.center} accessibilityLabel={label}>
      <View style={styles.dotsRow} accessibilityLabel={`${pin.length} digits entered`}>
        {Array.from({length: Math.max(AppLock.PIN_MIN, pin.length)}).map((_, i) => (
          <View key={i} style={[styles.pinDot, {borderColor: theme.textSecondary, backgroundColor: i < pin.length ? theme.accent : 'transparent'}]} />
        ))}
      </View>
      <View style={styles.keypad}>
        {KEYS.map((k) => (
          <Pressable
            key={k}
            onPress={() => press(k)}
            disabled={disabled || (k === 'ok' && !pin)}
            accessibilityRole="button"
            accessibilityLabel={k === 'back' ? 'Delete digit' : k === 'ok' ? 'Enter' : k}
            android_ripple={{color: 'rgba(255,255,255,0.12)', borderless: true}}
            style={[styles.key, {backgroundColor: k === 'back' || k === 'ok' ? 'transparent' : theme.bgSecondary}, k === 'ok' && pin && {backgroundColor: theme.accent}]}>
            {k === 'back' ? (
              <Icon name="back" size={24} color={theme.textSecondary} />
            ) : k === 'ok' ? (
              <Icon name="check" size={26} color={pin ? theme.onAccent : theme.textSecondary} />
            ) : (
              <Text style={[styles.keyText, {color: theme.text}]}>{k}</Text>
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const SIZE = 264;
const STEP = SIZE / 3;
const HIT = 36;
const center = (d) => ({x: (d % 3) * STEP + STEP / 2, y: Math.floor(d / 3) * STEP + STEP / 2});
const dotAt = (x, y) => {
  for (let d = 0; d < 9; d++) {
    const c = center(d);
    if (Math.hypot(c.x - x, c.y - y) <= HIT) return d;
  }
  return null;
};

/**
 * A 3x3 pattern: drag across the dots. Each dot is also a button, so a
 * screen reader can enter it dot by dot and then press Done.
 */
export function PatternPad({onSubmit, disabled, label}) {
  const {theme} = useTheme();
  const [dots, setDots] = useState([]);
  const dotsRef = useRef([]);
  const set = (next) => { dotsRef.current = next; setDots(next); };
  const touch = (x, y, start) => {
    if (disabled) return;
    const d = dotAt(x, y);
    if (start) set(d == null ? [] : [d]);
    else if (d != null) {
      const next = AppLock.withDot(dotsRef.current, d);
      if (next !== dotsRef.current) { Vibration.vibrate(6); set(next); }
    }
  };
  const end = () => {
    const done = dotsRef.current;
    set([]);
    if (done.length && !disabled) onSubmit(done);
  };
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => runOnJS(touch)(e.x, e.y, true))
    .onUpdate((e) => runOnJS(touch)(e.x, e.y, false))
    .onFinalize(() => runOnJS(end)());

  return (
    <View style={styles.center}>
      <GestureDetector gesture={pan}>
        <View style={{width: SIZE, height: SIZE}} accessibilityLabel={label}>
          <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill} pointerEvents="none">
            {dots.length > 1 ? (
              <Polyline
                points={dots.map((d) => `${center(d).x},${center(d).y}`).join(' ')}
                fill="none"
                stroke={theme.accent}
                strokeWidth={6}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.7}
              />
            ) : null}
          </Svg>
          {Array.from({length: 9}).map((_, d) => {
            const c = center(d);
            const on = dots.includes(d);
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityLabel={`Dot ${d + 1}`}
                accessibilityState={{selected: on}}
                onAccessibilityTap={() => set(AppLock.withDot(dotsRef.current, d))}
                style={[styles.patternHit, {left: c.x - 28, top: c.y - 28}]}>
                <View style={{width: on ? 24 : 14, height: on ? 24 : 14, borderRadius: 12, backgroundColor: on ? theme.accent : theme.textSecondary}} />
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
      {dots.length > 0 ? (
        <Pressable onPress={end} accessibilityRole="button" style={[styles.pill, {backgroundColor: theme.accent}]}>
          <Text style={{color: theme.onAccent, fontSize: 15, fontWeight: '600'}}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const name = (kind) => (kind === 'pin' ? 'PIN' : 'pattern');

/** Enter it, then again to confirm. */
export function LockSetup({kind, onDone, onCancel}) {
  const {theme} = useTheme();
  const [first, setFirst] = useState(null);
  const [error, setError] = useState(null);
  const take = (secret) => {
    const err = kind === 'pin' ? AppLock.pinError(secret) : AppLock.patternError(secret);
    if (err) return setError(err);
    if (first == null) { setFirst(secret); setError(null); return; }
    const same = kind === 'pin' ? first === secret : first.join('-') === secret.join('-');
    if (!same) { setFirst(null); setError(`The ${name(kind)}s did not match. Start again.`); Vibration.vibrate(60); return; }
    onDone(secret);
  };
  const prompt = first == null
    ? kind === 'pin' ? `Choose a PIN (${AppLock.PIN_MIN}–${AppLock.PIN_MAX} digits)` : `Draw a pattern (at least ${AppLock.PATTERN_MIN} dots)`
    : kind === 'pin' ? 'Enter the PIN again' : 'Draw the pattern again';
  return (
    <View style={styles.flow}>
      <Text style={[styles.title, {color: theme.text}]} accessibilityLiveRegion="polite">{prompt}</Text>
      <Text style={[styles.error, {color: theme.danger}]} accessibilityLiveRegion="assertive">{error || ' '}</Text>
      {kind === 'pin' ? <PinPad key={first == null ? 'a' : 'b'} label={prompt} onSubmit={take} /> : <PatternPad key={first == null ? 'a' : 'b'} label={prompt} onSubmit={take} />}
      <Pressable onPress={onCancel} accessibilityRole="button" style={styles.textBtn}>
        <Text style={{color: theme.textSecondary, fontSize: 15}}>Cancel</Text>
      </Pressable>
    </View>
  );
}

/** Asks for the current PIN or pattern. onPass gets the updated record. */
export function LockCheck({record, onRecord, onPass, title, bioLabel, onBio, children}) {
  const {theme} = useTheme();
  const [error, setError] = useState(null);
  const [now, setNow] = useState(Date.now());
  const wait = AppLock.waitMs(record, now);
  useEffect(() => {
    if (!wait) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const tryIt = (secret) => {
    const res = AppLock.verify(record, secret);
    onRecord(res.record);
    setNow(Date.now());
    if (res.ok) { setError(null); onPass(res.record); return; }
    Vibration.vibrate(80);
    setError(res.waitMs ? null : `Wrong ${name(record.kind)}.`);
  };
  const label = title || (record.kind === 'pin' ? 'Enter your PIN' : 'Draw your pattern');
  return (
    <View style={styles.flow}>
      <Text style={[styles.title, {color: theme.text}]}>{label}</Text>
      <Text style={[styles.error, {color: theme.danger}]} accessibilityLiveRegion="assertive">
        {wait ? `Too many tries. Try again in ${Math.ceil(wait / 1000)} s.` : error || ' '}
      </Text>
      {record.kind === 'pin' ? <PinPad label={label} disabled={wait > 0} onSubmit={tryIt} /> : <PatternPad label={label} disabled={wait > 0} onSubmit={tryIt} />}
      {bioLabel ? (
        <Pressable onPress={onBio} disabled={wait > 0} accessibilityRole="button" style={[styles.pill, styles.bioBtn, {borderColor: theme.border}]}>
          <Icon name="lock" size={18} color={theme.accent} />
          <Text style={{color: theme.accent, fontSize: 15, fontWeight: '600'}}>{bioLabel}</Text>
        </Pressable>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {alignItems: 'center', gap: 18},
  flow: {alignItems: 'center', gap: 10, paddingVertical: 18, paddingHorizontal: 12},
  title: {fontSize: 18, fontWeight: '600', textAlign: 'center'},
  error: {fontSize: 14, minHeight: 20, textAlign: 'center'},
  dotsRow: {flexDirection: 'row', gap: 14, minHeight: 16, marginBottom: 6},
  pinDot: {width: 14, height: 14, borderRadius: 7, borderWidth: 2},
  keypad: {width: 3 * 72 + 2 * 18, flexDirection: 'row', flexWrap: 'wrap', gap: 18},
  key: {width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center'},
  keyText: {fontSize: 28, fontWeight: '500'},
  patternHit: {position: 'absolute', width: 56, height: 56, alignItems: 'center', justifyContent: 'center'},
  pill: {minHeight: 44, paddingHorizontal: 20, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  bioBtn: {flexDirection: 'row', gap: 8, borderWidth: 1, marginTop: 6},
  textBtn: {padding: 10, minHeight: 44, justifyContent: 'center'},
});
