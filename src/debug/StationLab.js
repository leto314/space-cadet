import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { PageHeader } from "../components/PageKit";
import { PLANETS } from "../station/engine/planets.js";
import { station, useStation } from "../station/native/stationStore";
import { EFFECTS, StationView } from "../station/native/StationView";
import { SPACE_CADET } from "../theme/spaceCadet";
import { triggerSelectionHaptic } from "../utils/haptics";
import { DEBUG_COLOR } from "./DebugBadge";

const SHADOWS = [4096, 2048, 1024];
const FPS_CAPS = [60, 30];
const RESOLUTIONS = [{ value: 3, label: "Screen (up to 3x)" }, { value: 2, label: "2x" }, { value: 1.5, label: "1.5x" }];
const EFFECT_LABELS = { bloom: "Bloom", particles: "Particles", clouds: "Clouds", aurora: "Aurora", tilt: "Tilt-shift", ao: "Ambient occlusion" };

function Chip({ label, selected, onPress }) {
  return <Pressable onPress={() => { void triggerSelectionHaptic(); onPress(); }} style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && styles.pressed]}>
    <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
  </Pressable>;
}

// Settings → Debug mode → Station lab (Phase 0 of the Space Station): the station's island drawn by the app,
// to compare it with the web version and measure how smooth it is on the phone.
export function StationLab({ onBack, active }) {
  const { width } = useWindowDimensions();
  const [controls, setControls] = useState(null);
  const [fps, setFps] = useState(0);
  const [planet, setPlanet] = useState("terra");
  const [seed, setSeed] = useState(1);
  const [effects, setEffects] = useState({});
  const [shadow, setShadow] = useState(4096);
  const [maxFps, setMaxFps] = useState(60);
  const [resolution, setResolution] = useState(2);
  const [message, setMessage] = useState("Loading the island…");
  const size = Math.min(width, 520);
  const { timings, phase } = useStation();
  // The app's own station, what it holds on the GPU (a number that keeps growing while nothing new is built: a leak).
  const [memory, setMemory] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => setMemory(station.memory() && { ...station.memory(), fps: station.fps(), js: station.frameMs() }), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!controls) return undefined;
    setEffects(controls.effects());
    setMessage(null);
    const timer = setInterval(() => setFps(controls.fps()), 1000);
    return () => clearInterval(timer);
  }, [controls]);

  async function show(next) {
    if (!controls) return;
    setMessage("Loading…");
    await controls.newBase(next);
    setMessage(null);
  }

  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    <View style={styles.header}><PageHeader kicker="DEBUG MODE" title="Station lab" onBack={onBack} /></View>
    <View style={styles.stage}>
      <StationView key={resolution} size={size} active={active} maxFps={maxFps} maxPixelRatio={resolution} planet={planet} seed={seed} onReady={(next) => { setShadow(4096); setControls(next); }} />
      <View pointerEvents="none" style={styles.fps}><Text style={styles.fpsText}>{controls ? `${fps} FPS` : "…"}</Text></View>
    </View>
    {message ? <Text style={styles.message}>{message}</Text> : null}

    <View style={styles.body}>
      <Text style={styles.label}>PLANET</Text>
      <View style={styles.chips}>{PLANETS.map((entry) => <Chip key={entry.id} label={entry.name} selected={planet === entry.id} onPress={() => { setPlanet(entry.id); void show({ planet: entry.id, seed }); }} />)}</View>

      <Text style={styles.label}>ISLAND</Text>
      <View style={styles.chips}>
        <Chip label="Another island" onPress={() => { const next = seed + 1; setSeed(next); void show({ planet, seed: next }); }} />
        <Chip label="Build something" onPress={() => { void controls?.buildNext().then((name) => setMessage(name ? `${name} built.` : "Nothing more to build.")); }} />
      </View>

      <Text style={styles.label}>EFFECTS</Text>
      <View style={styles.chips}>{EFFECTS.map((id) => <Chip key={id} label={EFFECT_LABELS[id]} selected={Boolean(effects[id])} onPress={() => { const on = !effects[id]; controls?.setEffect(id, on); setEffects({ ...effects, [id]: on }); }} />)}</View>

      <Text style={styles.label}>SHADOW MAP</Text>
      <View style={styles.chips}>{SHADOWS.map((px) => <Chip key={px} label={`${px} px`} selected={shadow === px} onPress={() => { setShadow(px); controls?.setShadowSize(px); }} />)}</View>

      <Text style={styles.label}>PICTURES PER SECOND (AT MOST)</Text>
      <View style={styles.chips}>{FPS_CAPS.map((value) => <Chip key={value} label={`${value}`} selected={maxFps === value} onPress={() => setMaxFps(value)} />)}</View>

      <Text style={styles.label}>RESOLUTION</Text>
      <View style={styles.chips}>{RESOLUTIONS.map((entry) => <Chip key={entry.value} label={entry.label} selected={resolution === entry.value} onPress={() => { setControls(null); setMessage("Loading the island…"); setResolution(entry.value); }} />)}</View>

      <Text style={styles.label}>THE APP'S STATION: LOADING STEPS ({phase})</Text>
      {timings.length ? timings.map((entry) => <Text key={entry.name} style={styles.timing}>{entry.name} <Text style={styles.timingValue}>{entry.ms} ms</Text></Text>) : <Text style={styles.timing}>Not started yet.</Text>}
      {memory ? <Text style={styles.timing}>GPU: <Text style={styles.timingValue}>{memory.geometries}</Text> geometries · <Text style={styles.timingValue}>{memory.textures}</Text> textures · <Text style={styles.timingValue}>{memory.programs}</Text> shaders · <Text style={styles.timingValue}>{memory.calls}</Text> draw calls</Text> : null}
      {memory ? <Text style={styles.timing}>Home / Base: <Text style={styles.timingValue}>{memory.fps}</Text> pictures a second · <Text style={styles.timingValue}>{memory.js} ms</Text> of JavaScript per picture</Text> : null}

      <Text style={styles.hint}>Drag on the island to turn the camera a little, as on the web. The picture stops being drawn as soon as this page is closed.</Text>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 60 },
  header: { paddingHorizontal: 20 },
  stage: { alignItems: "center", marginTop: 8 },
  fps: { position: "absolute", top: 10, right: 14, paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" },
  fpsText: { color: DEBUG_COLOR, fontFamily: "Gontserrat-SemiBold", fontSize: 10, letterSpacing: 1 },
  message: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12, textAlign: "center", marginTop: 10 },
  body: { paddingHorizontal: 20 },
  label: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8, marginTop: 24, marginBottom: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { minHeight: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: SPACE_CADET.borderDefault, alignItems: "center", justifyContent: "center" },
  chipOn: { borderColor: DEBUG_COLOR, backgroundColor: `${DEBUG_COLOR}1A` },
  chipText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  chipTextOn: { color: DEBUG_COLOR },
  timing: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12, lineHeight: 20 },
  timingValue: { color: DEBUG_COLOR, fontFamily: "Nunito-Light", fontSize: 13 },
  hint: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, lineHeight: 16, marginTop: 22 },
  pressed: { transform: [{ scale: 0.96 }] },
});
