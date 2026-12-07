import { useEffect, useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { Easing, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

import { useStationValue } from "../station/native/stationStore";
import { CATEGORY_COLORS, SPACE_CADET } from "../theme/spaceCadet";

const RAINBOW = ["spatial", "logic", "memory", "multitasking", "attention", "mentalMath"].map((key) => CATEGORY_COLORS[key]);
const MIN_MS = 900;
const MAX_MS = 12000;

// The screen the app opens on, while the Space Station gets ready behind it (Home and its island are already laid
// out underneath): the name, a thin line of the six competences' colours running, a word. It leaves as soon as
// the station is ready (after MIN_MS at least, MAX_MS at most: the app never stays stuck on it), fading into Home.
export function LaunchScreen() {
  const ready = useStationValue((s) => s.phase === "ready" || s.phase === "error");
  const { width } = useWindowDimensions();
  const [shown, setShown] = useState(true);
  const [minDone, setMinDone] = useState(false);
  const run = useSharedValue(0);
  const breathe = useSharedValue(0);
  const lineWidth = Math.min(220, width * 0.5);

  useEffect(() => {
    run.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.cubic) }), -1, false);
    breathe.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.sin) }), -1, true);
    const min = setTimeout(() => setMinDone(true), MIN_MS);
    const max = setTimeout(() => setShown(false), MAX_MS);
    return () => { clearTimeout(min); clearTimeout(max); };
  }, [run, breathe]);
  useEffect(() => { if (ready && minDone) setShown(false); }, [ready, minDone]);

  const sweepStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -lineWidth + run.value * lineWidth * 2 }] }));
  const titleStyle = useAnimatedStyle(() => ({ opacity: 0.75 + 0.25 * breathe.value }));

  if (!shown) return null;
  return <Animated.View exiting={FadeOut.duration(550)} style={styles.screen}>
    <Animated.Text style={[styles.title, titleStyle]}>SPACE CADET</Animated.Text>
    <View style={[styles.track, { width: lineWidth }]}>
      <Animated.View style={[{ width: lineWidth, height: 2 }, sweepStyle]}>
        <LinearGradient colors={["rgba(255,255,255,0)", ...RAINBOW, "rgba(255,255,255,0)"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, zIndex: 100, backgroundColor: SPACE_CADET.black, alignItems: "center", justifyContent: "center" },
  title: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 20, letterSpacing: 10, marginLeft: 10 },
  track: { height: 2, borderRadius: 1, overflow: "hidden", marginTop: 26, backgroundColor: "rgba(255,255,255,0.08)" },
  caption: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, letterSpacing: 2.4, marginTop: 18, textTransform: "uppercase" },
});
