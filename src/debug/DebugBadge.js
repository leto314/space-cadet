import { StyleSheet, Text, View } from "react-native";

import { dayFromKey, weekdayIndex } from "../stats/days";
import { SPACE_CADET } from "../theme/spaceCadet";

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const DEBUG_COLOR = "#FFAD1F";

export const debugDayLabel = (dayKey) => { const day = dayFromKey(dayKey); return `${WEEKDAYS[weekdayIndex(dayKey)]} ${day.day} ${MONTHS[day.month]}`; };

// Shown on Home while the debug mode is on, so made-up statistics are never mistaken for real ones.
export function DebugBadge({ todayKey }) {
  return <View style={styles.badge}>
    <View style={styles.dot} />
    <Text style={styles.text}>DEBUG · {debugDayLabel(todayKey)}</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 24, borderRadius: 999, borderWidth: 1, borderColor: `${DEBUG_COLOR}66`, backgroundColor: `${DEBUG_COLOR}14` },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: DEBUG_COLOR },
  text: { color: DEBUG_COLOR, fontFamily: "Gontserrat-SemiBold", fontSize: 9, letterSpacing: 1.2 },
});
