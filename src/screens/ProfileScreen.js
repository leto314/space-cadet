import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { GearIcon } from "../components/NavIcons";
import { SPACE_CADET } from "../theme/spaceCadet";
import { triggerSelectionHaptic } from "../utils/haptics";

// The Profile page: account, saved progress and personalisation come later (ROADMAP.md). For now it holds the
// Settings button, top right.
export function ProfileScreen({ onOpenSettings }) {
  return <View style={styles.container}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.top}>
        <View>
          <Text style={styles.kicker}>CADET</Text>
          <Text style={styles.title}>Profile</Text>
        </View>
        <Pressable accessibilityLabel="Settings" hitSlop={10} onPress={() => { void triggerSelectionHaptic(); onOpenSettings(); }} style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}>
          <GearIcon color={SPACE_CADET.white} size={22} />
        </Pressable>
      </View>
      <Text style={styles.soon}>Your account, saved progress and personalisation will live here.</Text>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: SPACE_CADET.black },
  content: { paddingTop: 50, paddingBottom: 150, paddingHorizontal: 24 },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  kicker: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 2.1 },
  title: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 32, marginTop: 4 },
  settingsButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: SPACE_CADET.borderSubtle, backgroundColor: SPACE_CADET.surface1, marginTop: 2 },
  soon: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 13, lineHeight: 19, marginTop: 28 },
  pressed: { transform: [{ scale: 0.94 }] },
});
