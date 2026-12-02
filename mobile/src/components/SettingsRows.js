/**
 * GhostLink Mobile — settings rows, after AyuGram / exteraGram
 * (BasePreferencesActivity: UItem.asHeader, TextCell, TextCheckCell,
 * asShadow; see docs/research/messenger-teardown.md). The desktop settings
 * use the same shapes (index.html, .gls-* classes).
 *
 * A section is a card with its header inside, in the accent; rows are one
 * line with a plain icon and the current value on the right in the accent;
 * what a setting does is grey text under the card. A switch row is one
 * control: tapping anywhere on it flips the switch.
 */

import React from 'react';
import {View, Pressable, Switch, StyleSheet, Platform} from 'react-native';
import {Text} from './ScaledText';
import Icon from './Icon';
import {useTheme} from '../context/ThemeContext';

const RIPPLE = {color: 'rgba(255,255,255,0.06)'};
const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/** Card with an optional header inside and an optional note under it. */
export function SettingsSection({title, footer, children}) {
  const {theme} = useTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section}>
      <View style={[styles.card, {backgroundColor: theme.bgSecondary}]}>
        {title ? (
          <Text style={[styles.header, {color: theme.accent}]} accessibilityRole="header">
            {title}
          </Text>
        ) : null}
        {rows.map((row, i) =>
          React.isValidElement(row) ? React.cloneElement(row, {first: i === 0 && !title}) : row,
        )}
      </View>
      {footer ? (
        <Text style={[styles.footer, {color: theme.textSecondary}]}>{footer}</Text>
      ) : null}
    </View>
  );
}

/** The hairline above every row but the first, starting where the text does. */
function Divider({first, inset}) {
  const {theme} = useTheme();
  if (first) return null;
  return <View style={[styles.divider, {left: inset, backgroundColor: theme.border}]} />;
}

/**
 * One row: icon, title (with an optional second line), value on the right.
 * With onPress it is a button; without, it only shows something.
 */
export function SettingsRow({
  icon, title, subtitle, value, valueColor, onPress, danger, accent, disabled,
  mono, first, accessibilityLabel, accessibilityHint, right,
}) {
  const {theme} = useTheme();
  const tint = danger ? theme.danger : accent ? theme.accent : theme.text;
  const body = (
    <>
      <Divider first={first} inset={icon ? 56 : 16} />
      {icon ? (
        <View style={styles.icon}>
          <Icon name={icon} size={22} color={danger ? theme.danger : accent ? theme.accent : theme.textSecondary} />
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text style={[styles.title, {color: tint}]} numberOfLines={2}>{title}</Text>
        {subtitle ? (
          <Text
            style={[styles.subtitle, {color: theme.textSecondary}, mono && {fontFamily: MONO}]}
            numberOfLines={mono ? 2 : 3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, {color: valueColor || theme.accent}]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {right}
    </>
  );
  if (!onPress) {
    return <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      android_ripple={RIPPLE}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{disabled: !!disabled}}
      style={({pressed}) => [
        styles.row,
        pressed && Platform.OS === 'ios' && {backgroundColor: theme.bgTertiary},
        disabled && {opacity: 0.4},
      ]}>
      {body}
    </Pressable>
  );
}

/** Title and a switch; the whole row toggles (Telegram's TextCheckCell). */
export function SettingsSwitchRow({icon, title, subtitle, value, onValueChange, first, accessibilityLabel}) {
  const {theme} = useTheme();
  const toggle = () => onValueChange(!value);
  return (
    <Pressable
      onPress={toggle}
      android_ripple={RIPPLE}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{checked: !!value}}
      style={({pressed}) => [styles.row, pressed && Platform.OS === 'ios' && {backgroundColor: theme.bgTertiary}]}>
      <Divider first={first} inset={icon ? 56 : 16} />
      {icon ? (
        <View style={styles.icon}><Icon name={icon} size={22} color={theme.textSecondary} /></View>
      ) : null}
      <View style={styles.texts}>
        <Text style={[styles.title, {color: theme.text}]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, {color: theme.textSecondary}]}>{subtitle}</Text> : null}
      </View>
      {/* Drawn only: the row is the control, so the switch takes no touch
          and is not a second stop for screen readers. */}
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
        <Switch
          value={!!value}
          trackColor={{false: theme.bgTertiary, true: theme.accent + '70'}}
          thumbColor={value ? theme.accent : theme.textMuted}
          ios_backgroundColor={theme.bgTertiary}
        />
      </View>
    </Pressable>
  );
}

/** One choice of several: radio on the left (Telegram's RadioColorCell). */
export function SettingsRadioRow({title, selected, onPress, first, titleStyle, accessibilityLabel}) {
  const {theme} = useTheme();
  return (
    <Pressable
      onPress={onPress}
      android_ripple={RIPPLE}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{checked: !!selected, selected: !!selected}}
      style={({pressed}) => [styles.row, pressed && Platform.OS === 'ios' && {backgroundColor: theme.bgTertiary}]}>
      <Divider first={first} inset={56} />
      <View style={styles.icon}>
        <View
          style={[
            styles.radio,
            {borderColor: selected ? theme.accent : theme.textMuted, borderWidth: selected ? 6 : 2},
          ]}
        />
      </View>
      <Text style={[styles.title, styles.texts, {color: theme.text}, titleStyle]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: {marginBottom: 20},
  card: {borderRadius: 14, overflow: 'hidden'},
  header: {fontSize: 15, fontWeight: '600', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4},
  footer: {fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingTop: 8},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 16,
  },
  divider: {position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth},
  icon: {width: 24, alignItems: 'center'},
  texts: {flex: 1, minWidth: 0},
  title: {fontSize: 16},
  subtitle: {fontSize: 13, lineHeight: 18, marginTop: 2},
  value: {fontSize: 15, maxWidth: '50%'},
  radio: {width: 20, height: 20, borderRadius: 10},
});
