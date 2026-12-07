import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { BlurMask, Canvas, Fill, FractalNoise, Group, LinearGradient, Oval, RoundedRect, vec } from "@shopify/react-native-skia";
import { cancelAnimation, Easing, useDerivedValue, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

// The Home training cards, "glass" style: a dark tinted pane, a soft band of colour glowing along its lower edge,
// a fine grain over it (frosted glass), and a bright rim whose colour runs from the glow's warm end (top left) to
// its cool end (bottom right), brightest at the corners, never a hard line: it glows outwards (a soft halo
// around the card) and fades inwards. The classic style is GlowCard.js.
// `animate`: the glow drifts slowly (only the centred card, to spare the GPU).

const LOOP_MS = 7000;
const HALO = 14; // how far the glow reaches outside the card

// Per card: the pane's tint (top, bottom), the glow along the lower edge (left to right), the rim (top left to
// bottom right).
export const GLASS_CARDS = {
  training: {
    pane: ["#1A1222", "#120C1A"],
    glow: ["#FF6A6A", "#E8399A", "#9B45F0", "#5B6CFF", "#4FD6FF"],
    rim: ["rgba(255,160,200,0.9)", "rgba(255,190,225,0.45)", "rgba(255,255,255,0.22)", "rgba(165,135,255,0.55)", "rgba(110,200,255,0.85)", "rgba(110,235,255,1)"],
  },
  missions: {
    pane: ["#0F1424", "#0A0F1A"],
    glow: ["#3DFFA8", "#2FB6E8", "#3A6CFF", "#6A4CFF", "#B26BFF"],
    rim: ["rgba(130,255,205,0.85)", "rgba(150,240,225,0.42)", "rgba(255,255,255,0.22)", "rgba(120,150,255,0.55)", "rgba(165,130,255,0.85)", "rgba(195,150,255,1)"],
  },
  clearance: {
    pane: ["#16102A", "#0E0A1C"],
    glow: ["#FF4FD8", "#B44DF0", "#7C5CFF", "#5CA8FF", "#5CE1FF"],
    rim: ["rgba(255,150,235,0.9)", "rgba(240,175,245,0.45)", "rgba(255,255,255,0.22)", "rgba(150,140,255,0.55)", "rgba(100,195,255,0.85)", "rgba(110,230,255,1)"],
  },
};

export function GlassCard({ width, height, palette, radius = 26, animate = true, style, children }) {
  const clock = useSharedValue(0);
  useEffect(() => {
    if (animate) clock.value = withRepeat(withTiming(clock.value + 1, { duration: LOOP_MS, easing: Easing.linear }), -1, false);
    else cancelAnimation(clock);
  }, [animate, clock]);

  // The glow: a wide, flat, blurred oval sitting on the lower edge, drifting a little left and right.
  const glowRect = useDerivedValue(() => {
    const drift = Math.sin(clock.value * Math.PI * 2) * width * 0.05;
    return { x: -width * 0.15 + drift, y: height * 0.7, width: width * 1.3, height: height * 0.85 };
  });
  const glowStart = useDerivedValue(() => vec(-width * 0.15 + Math.sin(clock.value * Math.PI * 2) * width * 0.05, 0));
  const glowEnd = useDerivedValue(() => vec(width * 1.15 + Math.sin(clock.value * Math.PI * 2) * width * 0.05, 0));
  const inset = 0.6;

  const rimGradient = <LinearGradient start={vec(0, 0)} end={vec(width, height)} colors={palette.rim} />;
  return <View style={[{ width, height }, style]}>
    {/* The halo around the card, outside its edge (not clipped by its rounded corners). */}
    <Canvas pointerEvents="none" style={{ position: "absolute", left: -HALO, top: -HALO, width: width + HALO * 2, height: height + HALO * 2 }}>
      <Group transform={[{ translateX: HALO }, { translateY: HALO }]} opacity={0.55}>
        <RoundedRect x={0} y={0} width={width} height={height} r={radius} style="stroke" strokeWidth={2.5}>
          <LinearGradient start={vec(0, 0)} end={vec(width, height)} colors={palette.rim} />
          <BlurMask blur={HALO * 0.55} style="outer" />
        </RoundedRect>
      </Group>
    </Canvas>
    <View style={{ width, height, borderRadius: radius, overflow: "hidden" }}>
    <Canvas style={StyleSheet.absoluteFill}>
      <RoundedRect x={0} y={0} width={width} height={height} r={radius}><LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={palette.pane} /></RoundedRect>
      <Group opacity={0.55}>
        <Oval rect={glowRect}>
          <LinearGradient start={glowStart} end={glowEnd} colors={palette.glow} />
          <BlurMask blur={height * 0.22} style="normal" />
        </Oval>
      </Group>
      {/* A brighter, thinner line of the same colours right on the lower edge. */}
      <Group opacity={0.5}>
        <RoundedRect x={width * 0.04} y={height - 3} width={width * 0.92} height={6} r={3}>
          <LinearGradient start={vec(0, 0)} end={vec(width, 0)} colors={palette.glow} />
          <BlurMask blur={5} style="normal" />
        </RoundedRect>
      </Group>
      {/* Frosted grain. */}
      <Fill opacity={0.07} blendMode="overlay"><FractalNoise freqX={0.85} freqY={0.85} octaves={3} /></Fill>
      {/* The top of the pane catches a little light. */}
      <RoundedRect x={0} y={0} width={width} height={height * 0.5} r={radius}><LinearGradient start={vec(0, 0)} end={vec(0, height * 0.5)} colors={["rgba(255,255,255,0.06)", "rgba(255,255,255,0)"]} /></RoundedRect>
      {/* The rim fading inwards (a wide soft band inside the edge), then the line itself, softened. */}
      <RoundedRect x={0} y={0} width={width} height={height} r={radius} style="stroke" strokeWidth={9} opacity={0.26}>
        {rimGradient}
        <BlurMask blur={5} style="normal" />
      </RoundedRect>
      <RoundedRect x={inset} y={inset} width={width - inset * 2} height={height - inset * 2} r={radius - inset} style="stroke" strokeWidth={1.4} opacity={0.6}>
        {rimGradient}
        <BlurMask blur={1} style="normal" />
      </RoundedRect>
      <RoundedRect x={inset} y={inset} width={width - inset * 2} height={height - inset * 2} r={radius - inset} style="stroke" strokeWidth={0.7}>
        {rimGradient}
      </RoundedRect>
    </Canvas>
    {children}
    </View>
  </View>;
}
