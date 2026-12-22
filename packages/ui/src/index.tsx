import { createButton } from '@gluestack-ui/button';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  type PressableProps,
  ScrollView,
  StyleSheet,
  Text,
  type TextProps,
  View,
  type ViewProps,
} from 'react-native';
import {
  createContext,
  forwardRef,
  useContext,
  useState,
  type PropsWithChildren,
} from 'react';

export { FormScrollView } from './FormScrollView';

export function EvidenceSummary({
  evidence,
  applicability,
}: {
  evidence: 'high' | 'moderate' | 'limited' | 'unverified';
  applicability: string | null;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text>Evidence: {evidence[0].toUpperCase() + evidence.slice(1)}</Text>
      <Text>
        Applicability:{' '}
        {applicability
          ? applicability[0].toUpperCase() + applicability.slice(1)
          : 'Choose a Vehicle to assess'}
      </Text>
    </View>
  );
}

type GluestackStateProps = {
  states?: Record<string, boolean | undefined>;
};

export type ButtonTone = 'primary' | 'secondary' | 'selection' | 'danger';
const ButtonAppearance = createContext<{
  tone?: ButtonTone;
  selected: boolean;
}>({ selected: false });

const ButtonRoot = forwardRef<
  View,
  PressableProps & GluestackStateProps & { tone?: ButtonTone }
>(function ButtonRoot({ states, tone, style, ...props }, ref) {
  const selected = !!props.accessibilityState?.selected;
  const disabled = props.disabled || states?.disabled;
  return (
    <ButtonAppearance.Provider value={{ tone, selected }}>
      <Pressable
        ref={ref}
        {...props}
        accessibilityRole={props.accessibilityRole ?? 'button'}
        style={
          tone
            ? (state) => [
                typeof style === 'function' ? style(state) : style,
                styles.action,
                tone === 'primary'
                  ? styles.actionPrimary
                  : tone === 'danger'
                    ? styles.actionDanger
                    : styles.actionSecondary,
                tone === 'selection' && selected && styles.actionSelected,
                disabled && styles.actionDisabled,
                state.pressed && styles.actionPressed,
              ]
            : style
        }
      />
    </ButtonAppearance.Provider>
  );
});
const ButtonLabel = forwardRef<Text, TextProps & GluestackStateProps>(
  function ButtonLabel({ states: _states, style, children, ...props }, ref) {
    const { tone, selected } = useContext(ButtonAppearance);
    return (
      <Text
        ref={ref}
        {...props}
        style={[
          style,
          tone && styles.actionText,
          tone &&
            (tone === 'primary' || tone === 'danger'
              ? styles.actionLightText
              : styles.actionDarkText),
        ]}
      >
        {tone === 'selection' && selected ? '✓ ' : null}
        {children}
      </Text>
    );
  },
);
const ButtonGroup = forwardRef<View, ViewProps & GluestackStateProps>(
  function ButtonGroup({ states: _states, ...props }, ref) {
    return <View ref={ref} {...props} />;
  },
);
const ButtonSpinner = forwardRef<
  React.ComponentRef<typeof ActivityIndicator>,
  React.ComponentProps<typeof ActivityIndicator> & GluestackStateProps
>(function ButtonSpinner({ states: _states, ...props }, ref) {
  return <ActivityIndicator ref={ref} {...props} />;
});
const ButtonIcon = forwardRef<View, ViewProps & GluestackStateProps>(
  function ButtonIcon({ states: _states, ...props }, ref) {
    return <View ref={ref} {...props} />;
  },
);

export const Button = createButton({
  Root: ButtonRoot,
  Text: ButtonLabel,
  Group: ButtonGroup,
  Spinner: ButtonSpinner,
  Icon: ButtonIcon,
});
export const ButtonText = Button.Text;

export const tokens = {
  colors: {
    accent: '#c2410c',
    danger: '#b91c1c',
    selected: '#fff7ed',
    background: '#f8fafc',
    border: '#cbd5e1',
    muted: '#475569',
    surface: '#ffffff',
    text: '#0f172a',
  },
  radius: 12,
  spacing: {
    md: 16,
    lg: 24,
  },
} as const;

export function Screen({ children }: PropsWithChildren) {
  return <View style={styles.screen}>{children}</View>;
}

export function EmptyState({ body, title }: { body: string; title: string }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
    </View>
  );
}

export function GarageVehicleCard({
  configuration,
  identity,
  mileage,
  onPress,
  readyPartCount,
  title,
  upcomingEventCount,
}: {
  configuration: string;
  identity?: string;
  mileage: string;
  onPress: PressableProps['onPress'];
  readyPartCount: number;
  title: string;
  upcomingEventCount: number;
}) {
  return (
    <Pressable
      accessibilityLabel={`Open ${title}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.vehicleCard,
        pressed && styles.vehicleCardPressed,
      ]}
    >
      <Text style={styles.vehicleTitle}>{title}</Text>
      {identity ? <Text style={styles.vehicleIdentity}>{identity}</Text> : null}
      <Text style={styles.vehicleDetail}>{mileage}</Text>
      <Text style={styles.vehicleDetail}>{configuration}</Text>
      {readyPartCount > 0 || upcomingEventCount > 0 ? (
        <View style={styles.vehicleCounters}>
          {upcomingEventCount > 0 ? (
            <Text style={styles.vehicleCounter}>
              Upcoming events: {upcomingEventCount}
            </Text>
          ) : null}
          {readyPartCount > 0 ? (
            <Text style={styles.vehicleCounter}>
              Parts ready: {readyPartCount}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

export function OverviewSection({
  children,
  compact = false,
  emptyBody,
  title,
}: PropsWithChildren<{
  compact?: boolean;
  emptyBody?: string;
  title: string;
}>) {
  return (
    <View style={[styles.overviewSection, compact && styles.overviewCompact]}>
      <Text style={styles.overviewSectionTitle}>{title}</Text>
      {children ?? <Text style={styles.overviewSectionBody}>{emptyBody}</Text>}
    </View>
  );
}

export function Disclosure({
  title,
  expanded,
  onToggle,
  children,
}: PropsWithChildren<{
  title: string;
  expanded: boolean;
  onToggle(): void;
}>) {
  return (
    <View style={styles.disclosure}>
      <Button
        tone="secondary"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        onPress={() => {
          if (expanded) Keyboard.dismiss();
          onToggle();
        }}
      >
        <ButtonText>
          {title} {expanded ? '−' : '+'}
        </ButtonText>
      </Button>
      <View
        style={[styles.disclosure, !expanded && styles.hidden]}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </View>
    </View>
  );
}

export function DateField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(0);
  const first = new Date(0);
  first.setUTCFullYear(Math.floor(month / 12), month % 12, 1);
  const last = new Date(first);
  last.setUTCMonth(first.getUTCMonth() + 1, 0);
  const monthName = first.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return (
    <View style={styles.disclosure}>
      <Text>{label}</Text>
      <Button
        tone="secondary"
        accessibilityLabel={label}
        accessibilityHint="Opens a calendar to choose a date"
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          const today = new Date();
          setMonth(
            value
              ? Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1
              : today.getFullYear() * 12 + today.getMonth(),
          );
          setOpen(true);
        }}
      >
        <ButtonText>{value || 'Choose date'}</ButtonText>
      </Button>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <ScrollView contentContainerStyle={styles.calendarBackdrop}>
          <View style={styles.calendar} accessibilityViewIsModal>
            <Text style={styles.title}>{label}</Text>
            <View style={styles.calendarNavigation}>
              <Button
                tone="secondary"
                style={styles.calendarNavigationButton}
                accessibilityLabel="Previous month"
                disabled={disabled || month <= 12}
                onPress={() => setMonth(month - 1)}
              >
                <ButtonText>‹</ButtonText>
              </Button>
              <Text accessibilityRole="header" style={styles.calendarMonth}>
                {monthName}
              </Text>
              <Button
                tone="secondary"
                style={styles.calendarNavigationButton}
                accessibilityLabel="Next month"
                disabled={disabled || month >= 119999}
                onPress={() => setMonth(month + 1)}
              >
                <ButtonText>›</ButtonText>
              </Button>
            </View>
            <View style={styles.calendarGrid}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <Text key={day} style={styles.calendarWeekday}>
                  {day}
                </Text>
              ))}
              {Array.from(
                { length: first.getUTCDay() + last.getUTCDate() },
                (_, index) => {
                  const day = index - first.getUTCDay() + 1;
                  const date = `${String(first.getUTCFullYear()).padStart(4, '0')}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  return day < 1 ? (
                    <View key={index} style={styles.calendarCell} />
                  ) : (
                    <Pressable
                      key={index}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.action,
                        styles.actionSecondary,
                        styles.calendarCell,
                        value === date && styles.actionSelected,
                        disabled && styles.actionDisabled,
                        pressed && styles.actionPressed,
                      ]}
                      accessibilityLabel={date}
                      accessibilityState={{ selected: value === date }}
                      disabled={disabled}
                      onPress={() => {
                        onChange(date);
                        setOpen(false);
                      }}
                    >
                      <Text style={[styles.actionText, styles.actionDarkText]}>
                        {day}
                      </Text>
                    </Pressable>
                  );
                },
              )}
            </View>
            <Button tone="secondary" onPress={() => setOpen(false)}>
              <ButtonText>Cancel date selection</ButtonText>
            </Button>
          </View>
        </ScrollView>
      </Modal>
    </View>
  );
}

export function QuickAddButton({ onPress }: Pick<PressableProps, 'onPress'>) {
  return (
    <Button
      accessibilityLabel="Quick Add"
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickAdd,
        pressed && styles.quickAddPressed,
      ]}
    >
      <ButtonText style={styles.quickAddText}>+ Quick Add</ButtonText>
    </Button>
  );
}

const styles = StyleSheet.create({
  calendarBackdrop: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    padding: 8,
  },
  calendar: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radius,
    padding: 8,
    gap: 16,
  },
  calendarNavigation: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarNavigationButton: { minWidth: 48 },
  calendarMonth: { color: tokens.colors.text, fontSize: 18, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: { width: '14.285714%', paddingHorizontal: 0 },
  calendarWeekday: {
    width: '14.285714%',
    textAlign: 'center',
    color: tokens.colors.muted,
    paddingVertical: 8,
  },
  disclosure: { gap: 12 },
  hidden: { display: 'none' },
  action: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionPrimary: {
    backgroundColor: tokens.colors.accent,
    borderColor: tokens.colors.accent,
  },
  actionSecondary: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
  },
  actionSelected: {
    backgroundColor: tokens.colors.selected,
    borderColor: tokens.colors.accent,
    borderWidth: 2,
  },
  actionDanger: {
    backgroundColor: tokens.colors.danger,
    borderColor: tokens.colors.danger,
  },
  actionDisabled: { opacity: 0.5 },
  actionPressed: { opacity: 0.75 },
  actionText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  actionLightText: { color: '#ffffff' },
  actionDarkText: { color: tokens.colors.text },
  body: {
    color: tokens.colors.muted,
    fontSize: 16,
    lineHeight: 24,
    marginTop: 8,
    textAlign: 'center',
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    maxWidth: 480,
    padding: tokens.spacing.lg,
    width: '100%',
  },
  overviewSection: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    padding: tokens.spacing.md,
    width: '100%',
  },
  overviewCompact: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingVertical: 4,
  },
  overviewSectionBody: {
    color: tokens.colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
  overviewSectionTitle: {
    color: tokens.colors.text,
    fontSize: 18,
    fontWeight: '700',
  },
  quickAdd: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: 24,
    bottom: 76,
    elevation: 4,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 20,
    position: 'absolute',
    right: tokens.spacing.md,
    shadowColor: '#000000',
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  quickAddPressed: {
    opacity: 0.8,
  },
  quickAddText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  screen: {
    alignItems: 'center',
    backgroundColor: tokens.colors.background,
    flex: 1,
    justifyContent: 'center',
    padding: tokens.spacing.lg,
  },
  title: {
    color: tokens.colors.text,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  vehicleCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    padding: tokens.spacing.md,
    width: '100%',
  },
  vehicleCardPressed: { opacity: 0.8 },
  vehicleCounter: { color: tokens.colors.muted, fontSize: 13 },
  vehicleCounters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 8,
  },
  vehicleDetail: { color: tokens.colors.text, fontSize: 15, marginTop: 6 },
  vehicleIdentity: { color: tokens.colors.muted, fontSize: 15, marginTop: 4 },
  vehicleTitle: { color: tokens.colors.text, fontSize: 20, fontWeight: '700' },
});
