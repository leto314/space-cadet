import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { PageHeader } from "../components/PageKit";
import { dailyGameFor } from "../daily/registry";
import { addDays } from "../stats/days";
import { COMPETENCES } from "../stats/formulas";
import { clearAll, replaceAll } from "../stats/storage";
import { useStats } from "../stats/useStats";
import { CATEGORY_COLORS, getCategoryLabel, SPACE_CADET } from "../theme/spaceCadet";
import { triggerSelectionHaptic } from "../utils/haptics";
import { DEBUG_COLOR, debugDayLabel } from "./DebugBadge";
import { setDebugEnabled, updateDebug } from "./debugStore";
import { generateHistory, SCENARIOS, TRENDS } from "./scenarios";

const REGULARITY = [0.25, 0.5, 0.8, 1];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const tap = (action) => () => { void triggerSelectionHaptic(); action(); };

function Switch({ value, onChange }) {
  return <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} hitSlop={8} onPress={tap(() => onChange(!value))} style={[styles.switch, value && styles.switchOn]}>
    <View style={[styles.knob, value && styles.knobOn]} />
  </Pressable>;
}

function Chip({ label, selected, onPress, color }) {
  return <Pressable onPress={tap(onPress)} style={({ pressed }) => [styles.chip, selected && { borderColor: color ?? SPACE_CADET.white, backgroundColor: `${color ?? "#FFFFFF"}1A` }, pressed && styles.pressed]}>
    <Text style={[styles.chipText, selected && { color: color ?? SPACE_CADET.white }]}>{label}</Text>
  </Pressable>;
}

// − value +. A tap moves by `step`, holding a button moves by ten steps.
function Stepper({ value, step, min, max, format = String, onChange }) {
  const move = (amount) => onChange(clamp(value + amount, min, max));
  return <View style={styles.stepper}>
    <Pressable hitSlop={6} onPress={tap(() => move(-step))} onLongPress={tap(() => move(-step * 10))} style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}><Text style={styles.stepSign}>−</Text></Pressable>
    <Text style={styles.stepValue}>{format(value)}</Text>
    <Pressable hitSlop={6} onPress={tap(() => move(step))} onLongPress={tap(() => move(step * 10))} style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}><Text style={styles.stepSign}>+</Text></Pressable>
  </View>;
}

function Line({ label, hint, children, last }) {
  return <View style={[styles.line, !last && styles.lineDivider]}>
    <View style={styles.lineText}><Text style={styles.lineLabel}>{label}</Text>{hint ? <Text style={styles.lineHint}>{hint}</Text> : null}</View>
    {children}
  </View>;
}

function Button({ label, onPress, variant = "primary" }) {
  return <Pressable onPress={tap(onPress)} style={({ pressed }) => [styles.button, styles[variant], pressed && styles.pressed]}>
    <Text style={[styles.buttonText, variant === "primary" && styles.buttonTextPrimary, variant === "danger" && styles.buttonTextDanger]}>{label}</Text>
  </Pressable>;
}

// Profile → Settings → Debug mode: a sandbox profile to fill with made-up histories, a simulated day and
// made-up rankings, to see Home and Statistics in every situation. The real statistics are never touched.
export function DebugScreen({ onBack }) {
  const { summary, debug } = useStats();
  const [message, setMessage] = useState(null);
  const generator = debug.generator;
  const todayKey = summary?.todayKey;
  const realKey = todayKey ? addDays(todayKey, -(debug.enabled ? debug.dayOffset : 0)) : null;

  const setGenerator = (change) => { void updateDebug({ generator: { ...generator, ...change, preset: change.preset ?? null } }); };
  async function generate(settings = generator) {
    if (!todayKey) return;
    const data = generateHistory({ ...settings, todayKey, seed: settings.seed ?? 1, gameFor: dailyGameFor });
    await replaceAll(data);
    setMessage(`History generated: ${data.cadetDays.length} days played, ${data.missions.length} missions.`);
  }
  function choosePreset(key) {
    const next = { ...SCENARIOS[key], preset: key, seed: generator.seed ?? 1 };
    void updateDebug({ generator: next });
    void generate(next);
  }
  const toggleToday = (competence) => setGenerator({ todayDone: generator.todayDone.includes(competence) ? generator.todayDone.filter((entry) => entry !== competence) : [...generator.todayDone, competence] });
  const setLevel = (competence, level) => setGenerator({ levels: { ...generator.levels, [competence]: level } });
  const offsetLabel = debug.dayOffset === 0 ? "today" : `${debug.dayOffset > 0 ? "+" : ""}${debug.dayOffset} day${Math.abs(debug.dayOffset) === 1 ? "" : "s"}`;

  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    <PageHeader kicker="SETTINGS" title="Debug mode" onBack={onBack} />
    <Text style={styles.note}>Fake results and statistics to see every case on Home and Statistics. Everything happens in a sandbox: your real statistics are kept aside and come back when the debug mode is turned off.</Text>

    <View style={[styles.card, debug.enabled && styles.cardOn]}>
      <Line label="Debug mode" hint={debug.enabled ? "On: the app shows the sandbox" : "Off: the app shows your real statistics"} last>
        <Switch value={debug.enabled} onChange={(enabled) => { setMessage(null); void setDebugEnabled(enabled); }} />
      </Line>
    </View>

    {debug.enabled ? <>
      <Text style={styles.sectionLabel}>SIMULATED DAY</Text>
      <View style={styles.card}>
        <Line label={todayKey ? debugDayLabel(todayKey) : "…"} hint={`Real day ${realKey ? debugDayLabel(realKey) : "…"} · ${offsetLabel}`} last>
          <Stepper value={debug.dayOffset} step={1} min={-365} max={365} format={(value) => (value > 0 ? `+${value}` : String(value))} onChange={(dayOffset) => { void updateDebug({ dayOffset }); }} />
        </Line>
      </View>
      <Text style={styles.hint}>Moves "today" for the whole app: the week, the streak, and the day of the daily games and mission. Move it after generating a history to watch the days go by.</Text>

      <Text style={styles.sectionLabel}>HISTORY</Text>
      <View style={styles.chips}>{Object.entries(SCENARIOS).map(([key, scenario]) => <Chip key={key} label={scenario.label} selected={generator.preset === key} color={DEBUG_COLOR} onPress={() => choosePreset(key)} />)}</View>
      <Text style={styles.hint}>A preset fills the settings below and generates its history at once.</Text>

      <View style={[styles.card, styles.cardSpaced]}>
        <Line label="History" hint="Days before today"><Stepper value={generator.days} step={7} min={0} max={365} format={(value) => `${value} d`} onChange={(days) => setGenerator({ days })} /></Line>
        <Line label="Streak" hint="Days in a row, up to today"><Stepper value={generator.streak} step={1} min={0} max={365} format={(value) => `${value} d`} onChange={(streak) => setGenerator({ streak })} /></Line>
        <View style={[styles.block, styles.lineDivider]}>
          <Text style={styles.lineLabel}>Regularity</Text><Text style={styles.lineHint}>Share of the older days played</Text>
          <View style={styles.chipsInline}>{REGULARITY.map((value) => <Chip key={value} label={`${Math.round(value * 100)}%`} selected={generator.regularity === value} onPress={() => setGenerator({ regularity: value })} />)}</View>
        </View>
        <View style={[styles.block, styles.lineDivider]}>
          <Text style={styles.lineLabel}>Trend</Text><Text style={styles.lineHint}>How the results move towards the levels below</Text>
          <View style={styles.chipsInline}>{TRENDS.map((trend) => <Chip key={trend} label={trend} selected={generator.trend === trend} onPress={() => setGenerator({ trend })} />)}</View>
        </View>
        <Line label="Daily missions" hint="On most days played" last><Switch value={generator.missions} onChange={(missions) => setGenerator({ missions })} /></Line>
      </View>

      <Text style={styles.sectionLabel}>LEVEL PER COMPETENCE</Text>
      <View style={styles.card}>
        {COMPETENCES.map((competence, index) => <View key={competence} style={[styles.levelLine, index < COMPETENCES.length - 1 && styles.lineDivider]}>
          <View style={styles.levelText}>
            <Text style={[styles.levelName, { color: CATEGORY_COLORS[competence] }]}>{getCategoryLabel(competence).toUpperCase()}</Text>
            <View style={styles.levelTrack}><View style={[styles.levelFill, { width: `${generator.levels[competence] / 10}%`, backgroundColor: CATEGORY_COLORS[competence] }]} /></View>
          </View>
          <Stepper value={generator.levels[competence]} step={50} min={0} max={1000} onChange={(level) => setLevel(competence, level)} />
        </View>)}
      </View>
      <Text style={styles.hint}>The average daily score in each competence (0–1000). Hold − or + to move by 500.</Text>

      <Text style={styles.sectionLabel}>TODAY</Text>
      <View style={styles.card}>
        <View style={[styles.block, styles.lineDivider]}>
          <Text style={styles.lineLabel}>Daily games already played</Text>
          <View style={styles.chipsInline}>{COMPETENCES.map((competence) => <Chip key={competence} label={getCategoryLabel(competence)} color={CATEGORY_COLORS[competence]} selected={generator.todayDone.includes(competence)} onPress={() => toggleToday(competence)} />)}</View>
        </View>
        <Line label="Daily mission flown" last><Switch value={generator.todayMission} onChange={(todayMission) => setGenerator({ todayMission })} /></Line>
      </View>

      <View style={styles.actions}>
        <Button label="Generate history" onPress={() => { void generate(); }} />
        <Button label="Same settings, other results" variant="secondary" onPress={() => { const next = { ...generator, seed: (generator.seed ?? 1) + 1 }; void updateDebug({ generator: next }); void generate(next); }} />
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}

      <Text style={styles.sectionLabel}>RANKINGS</Text>
      <View style={styles.card}>
        <Line label="Show rankings" hint="Made up from the levels (real ones need the server)" last><Switch value={debug.rankings} onChange={(rankings) => { void updateDebug({ rankings }); }} /></Line>
      </View>

      <Text style={styles.sectionLabel}>SANDBOX</Text>
      <Text style={[styles.hint, styles.hintTop]}>Daily games and missions played while the debug mode is on are recorded here too.</Text>
      <View style={styles.actions}><Button label="Empty the sandbox" variant="danger" onPress={() => { void clearAll().then(() => setMessage(null)); }} /></View>
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 80, paddingHorizontal: 20 },
  note: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 13, lineHeight: 19, marginTop: 10, marginBottom: 22, paddingHorizontal: 4 },
  sectionLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8, marginTop: 30, marginBottom: 10, paddingHorizontal: 4 },
  hint: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, lineHeight: 16, marginTop: 9, paddingHorizontal: 4 },
  hintTop: { marginTop: 0, marginBottom: 12 },
  card: { borderRadius: 20, backgroundColor: SPACE_CADET.surface1, borderWidth: 1, borderColor: SPACE_CADET.borderSubtle, overflow: "hidden" },
  cardOn: { borderColor: `${DEBUG_COLOR}55` },
  cardSpaced: { marginTop: 16 },
  line: { minHeight: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  lineDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: SPACE_CADET.borderDefault },
  lineText: { flex: 1 },
  lineLabel: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  lineHint: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, lineHeight: 15, marginTop: 3 },
  block: { paddingHorizontal: 16, paddingVertical: 14 },
  switch: { width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: SPACE_CADET.surface4 },
  switchOn: { backgroundColor: DEBUG_COLOR },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: SPACE_CADET.white },
  knobOn: { transform: [{ translateX: 20 }] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chipsInline: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  chip: { minHeight: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: SPACE_CADET.borderDefault, alignItems: "center", justifyContent: "center" },
  chipText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepButton: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.surface3 },
  stepSign: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 20, lineHeight: 22 },
  stepValue: { minWidth: 52, textAlign: "center", color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 16 },
  levelLine: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  levelText: { flex: 1 },
  levelName: { fontFamily: "Gontserrat-SemiBold", fontSize: 10, letterSpacing: 1.3 },
  levelTrack: { height: 3, borderRadius: 2, backgroundColor: SPACE_CADET.surface4, marginTop: 9, overflow: "hidden" },
  levelFill: { height: 3, borderRadius: 2 },
  actions: { gap: 10, marginTop: 22 },
  button: { minHeight: 52, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: SPACE_CADET.white },
  secondary: { borderWidth: 1, borderColor: SPACE_CADET.borderDefault },
  danger: { borderWidth: 1, borderColor: "rgba(255,90,90,0.4)" },
  buttonText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  buttonTextPrimary: { color: SPACE_CADET.black },
  buttonTextDanger: { color: "#FF7A7A" },
  message: { color: DEBUG_COLOR, fontFamily: "Gontserrat-Regular", fontSize: 12, textAlign: "center", marginTop: 12 },
  pressed: { transform: [{ scale: 0.96 }] },
});
