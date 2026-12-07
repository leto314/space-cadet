import { StyleSheet, Text, View } from "react-native";

import { SPACE_CADET } from "../theme/spaceCadet";

const BAR_MAX_HEIGHT = 84;
const formatPoints = (points) => Math.round(points).toLocaleString("en-US");

// The week so far (Monday to Sunday): one bar per day, as tall as the cadet points earned; a small dash for a day
// without training.
export function WeekChart({ summary }) {
  const week = summary?.week ?? [];
  const best = Math.max(...week.map((day) => day.points), 1);
  return <View style={styles.week}>
    <View style={styles.weekTop}>
      <Text style={styles.stripLabel}>THIS WEEK</Text>
      <Text style={styles.weekTotal}>{formatPoints(summary?.weekTotal ?? 0)} <Text style={styles.weekUnit}>points</Text></Text>
    </View>
    <View style={styles.bars}>
      {week.map((day) => <View key={day.dayKey} style={styles.barColumn}>
        <View style={styles.barTrack}>
          {day.played
            ? <View style={[styles.bar, { height: Math.max(10, (day.points / best) * BAR_MAX_HEIGHT) }, day.today && styles.barToday]} />
            : <View style={[styles.barEmpty, day.future && styles.barFuture]} />}
        </View>
        <Text style={[styles.barLabel, day.today && styles.barLabelToday]}>{day.label}</Text>
      </View>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  stripLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8 },
  week: { paddingHorizontal: 24, marginTop: 40 },
  weekTop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  weekTotal: { color: SPACE_CADET.white, fontFamily: "Nunito-ExtraLight", fontSize: 15 },
  weekUnit: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13 },
  bars: { flexDirection: "row", justifyContent: "space-between", marginTop: 22 },
  barColumn: { flex: 1, alignItems: "center" },
  barTrack: { height: BAR_MAX_HEIGHT, justifyContent: "flex-end", alignItems: "center" },
  bar: { width: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.34)" },
  barToday: { backgroundColor: SPACE_CADET.white, shadowColor: SPACE_CADET.white, shadowOpacity: 0.7, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
  barEmpty: { width: 9, height: 2, borderRadius: 1, backgroundColor: "rgba(255,255,255,0.3)" },
  barFuture: { backgroundColor: "rgba(255,255,255,0.12)" },
  barLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1, marginTop: 12 },
  barLabelToday: { color: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold" },
});
