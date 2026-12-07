import { useEffect } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { SPACE_CADET } from "../theme/spaceCadet";
import { BackArrowIcon } from "./NavIcons";

// A page that slides in from the right and back out (the Settings page, and its sub-pages).
export function SlidePage({ onClosed, children, closing }) {
  const { width } = useWindowDimensions();
  const x = useSharedValue(width);
  useEffect(() => { x.value = withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) }); }, [x]);
  useEffect(() => {
    if (closing) x.value = withTiming(width, { duration: 240, easing: Easing.in(Easing.cubic) }, (finished) => { if (finished) runOnJS(onClosed)(); });
  }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return <Animated.View style={[styles.page, style]}>{children}</Animated.View>;
}

export function PageHeader({ kicker, title, onBack }) {
  return <View style={styles.header}>
    <Pressable accessibilityLabel="Back" hitSlop={12} onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><BackArrowIcon color={SPACE_CADET.white} /></Pressable>
    <Text style={styles.kicker}>{kicker}</Text>
    <Text style={styles.title}>{title}</Text>
  </View>;
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, zIndex: 30, backgroundColor: SPACE_CADET.black },
  header: { marginBottom: 6 },
  back: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", marginLeft: -9, marginBottom: 14 },
  kicker: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 2.1, paddingHorizontal: 4 },
  title: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 32, marginTop: 4, paddingHorizontal: 4 },
  pressed: { transform: [{ scale: 0.94 }] },
});
