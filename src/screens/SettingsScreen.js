import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ChevronIcon } from "../components/NavIcons";
import { PageHeader, SlidePage } from "../components/PageKit";
import { DEBUG_COLOR } from "../debug/DebugBadge";
import { updateDebug, useDebug } from "../debug/debugStore";
import { DebugScreen } from "../debug/DebugScreen";
import { StationLab } from "../debug/StationLab";
import { SPACE_CADET } from "../theme/spaceCadet";
import { triggerSelectionHaptic } from "../utils/haptics";

function Row({ label, value, valueColor, onPress, last }) {
  return <Pressable onPress={() => { void triggerSelectionHaptic(); onPress(); }} style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.rowPressed]}>
    <Text style={styles.rowLabel}>{label}</Text>
    {value ? <Text style={[styles.rowValue, valueColor && { color: valueColor }]}>{value}</Text> : null}
    <ChevronIcon color={SPACE_CADET.textTertiary} />
  </Pressable>;
}

// Profile → Settings. Only the developer section exists for now (sound, voice, haptics and the account come
// with the Profile page); it is left out of release builds.
export function SettingsScreen({ onClose }) {
  const debug = useDebug();
  const [closing, setClosing] = useState(false);
  const [subPage, setSubPage] = useState(null);
  const [subClosing, setSubClosing] = useState(false);

  return <SlidePage closing={closing} onClosed={onClose}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <PageHeader kicker="PROFILE" title="Settings" onBack={() => setClosing(true)} />
      <Text style={styles.note}>Sound, voice, haptics and your account will be set here.</Text>
      {/* (The developer tools: in development, or in a production bundle started with EXPO_PUBLIC_DEV_TOOLS=1, to
          measure the station as it runs for real: npx expo start --no-dev --minify.) */}
      {__DEV__ || process.env.EXPO_PUBLIC_DEV_TOOLS === "1" ? <>
        <Text style={styles.sectionLabel}>DEVELOPER</Text>
        <View style={styles.card}>
          <Row label="Debug mode" value={debug.enabled ? "On" : "Off"} valueColor={debug.enabled ? DEBUG_COLOR : null} onPress={() => { setSubClosing(false); setSubPage("debug"); }} />
          <Row label="Station lab" value="3D test" onPress={() => { setSubClosing(false); setSubPage("station"); }} />
          <Row label="Training cards" value={debug.cardStyle === "classic" ? "Classic" : "Glass"} onPress={() => { void updateDebug({ cardStyle: debug.cardStyle === "classic" ? "glass" : "classic" }); }} last />
        </View>
      </> : null}
    </ScrollView>
    {subPage === "debug" ? <SlidePage closing={subClosing} onClosed={() => setSubPage(null)}><DebugScreen onBack={() => setSubClosing(true)} /></SlidePage> : null}
    {subPage === "station" ? <SlidePage closing={subClosing} onClosed={() => setSubPage(null)}><StationLab active={!subClosing} onBack={() => setSubClosing(true)} /></SlidePage> : null}
  </SlidePage>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 60, paddingHorizontal: 20 },
  note: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 13, lineHeight: 19, marginTop: 10, paddingHorizontal: 4 },
  sectionLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8, marginTop: 34, marginBottom: 10, paddingHorizontal: 4 },
  card: { borderRadius: 20, backgroundColor: SPACE_CADET.surface1, borderWidth: 1, borderColor: SPACE_CADET.borderSubtle, overflow: "hidden" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, gap: 10 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: SPACE_CADET.borderDefault },
  rowPressed: { backgroundColor: SPACE_CADET.surface2 },
  rowLabel: { flex: 1, color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  rowValue: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13 },
});
