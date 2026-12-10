import { useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, FadeIn, FadeOut, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AlphaType, ColorType, ImageFormat, Skia } from "@shopify/react-native-skia";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Path } from "react-native-svg";

import { BackArrowIcon } from "../components/NavIcons";
import { CREW_ROLES, getBuildingType, getPlanet, getTree, keyName, roleName, ROUTE } from "../station/engine/index.js";
import { DECORATION_NAMES, needs, RESOURCE_LABELS, unlockText } from "../station/native/journeyText";
import { station, useStation, ZOOM_LEVELS } from "../station/native/stationStore";
import { buildingPicture, crewPicture } from "../station/native/thumbnails";
import { SPACE_CADET } from "../theme/spaceCadet";
import { triggerErrorHaptic, triggerSelectionHaptic, triggerSuccessHaptic } from "../utils/haptics";

// Native Liquid Glass only exists on iOS 26+ (and needs the native module); everywhere else, a blur (AppNavBar).
let GlassView = null;
try {
  const glass = require("expo-glass-effect");
  if (glass.isLiquidGlassAvailable() && glass.isGlassEffectAPIAvailable()) GlassView = glass.GlassView;
} catch {}

// (Dev: a tab of tools for building and testing quickly, for now.)
const TABS = [{ key: "build", label: "Build" }, { key: "crew", label: "Crew" }, { key: "dev", label: "Dev" }];
const TAB_BAR = 60;
const HANDLE = 22;
// The sheet's heights (share of the screen): open by default on Build, pulled up further, or down to its tabs.
export const SHEET = { open: 0.38, full: 0.62 };
const TOP_BAR = 64;
const ACCENT = "#8FD3FF";
const DONE = "#8BE36B";
const PAD = 18;
const GAP = 12;
// The resources in the app's own colours (its six competences).
const RESOURCE_COLORS = { power: SPACE_CADET.multitasking, storage: SPACE_CADET.memory, water: SPACE_CADET.mentalMath, food: SPACE_CADET.logic, materials: SPACE_CADET.attention, research: SPACE_CADET.spatial };
const tap = (action) => () => { void triggerSelectionHaptic(); action(); };

// --- Pictures: a building on its piece of ground, a crew member (thumbnails.js) -------------------------------
// Shown as plain images: their pixels encoded once to a PNG (by Skia, no canvas) and kept. (A Skia canvas per
// card was a GPU surface each: on the web, one WebGL context each, and past the browser's limit the island's own
// context was lost.)
const pictureUris = new Map();
function pictureUri(id, draw) {
  if (!pictureUris.has(id)) {
    const renderer = station.instance?.view.renderer;
    if (!renderer) return Promise.reject(new Error("The station is not ready"));
    pictureUris.set(id, draw(renderer).then((picture) => {
      const image = Skia.Image.MakeImage({ width: picture.width, height: picture.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }, Skia.Data.fromBytes(picture.data), picture.width * 4);
      return `data:image/png;base64,${image.encodeToBase64(ImageFormat.PNG, 100)}`;
    }));
    pictureUris.get(id).catch(() => pictureUris.delete(id));
  }
  return pictureUris.get(id);
}

function Picture({ id, draw, size, style }) {
  const [uri, setUri] = useState(null);
  useEffect(() => {
    let alive = true;
    pictureUri(id, draw).then((next) => { if (alive) setUri(next); }).catch(() => {});
    return () => { alive = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={[{ width: size, height: size }, style]}>
    {uri ? <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}><Image source={{ uri }} style={{ width: size, height: size }} resizeMode="contain" /></Animated.View> : <View style={styles.pictureWaiting} />}
  </View>;
}
const buildingImage = (planet, key, size) => <Picture id={`b|${planet}|${key}`} draw={(renderer) => buildingPicture(renderer, planet, key)} size={size} />;

// --- The resources: rings filling up towards the launch ------------------------------------------------------------

// A ring in sections, one per unit the launch needs (or per unit there is, past that): the ones there are lit.
function ResourceRing({ resource, have, need, size = 52 }) {
  const color = RESOURCE_COLORS[resource] ?? SPACE_CADET.white;
  const sections = Math.max(1, Math.min(12, need || have || 1));
  const lit = Math.min(sections, have);
  const r = size / 2 - 4;
  const length = 2 * Math.PI * r;
  const gap = sections > 1 ? Math.min(6, length / sections / 3) : 0;
  const piece = length / sections - gap;
  const dashes = (count) => (count <= 0 ? [0, length] : [...Array.from({ length: count }, () => [piece, gap]).flat().slice(0, -1), gap + (sections - count) * (piece + gap)]);
  return <View style={styles.ring}>
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={4} fill="none" strokeDasharray={dashes(sections)} strokeLinecap="round" />
        {lit > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={4} fill="none" strokeDasharray={dashes(lit)} strokeLinecap="round" /> : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.ringMiddle]}>
        <Text style={[styles.ringValue, { color: lit ? SPACE_CADET.white : SPACE_CADET.textTertiary }]}>{have}</Text>
        {need ? <Text style={styles.ringNeed}>/{need}</Text> : null}
      </View>
    </View>
    <Text style={[styles.ringLabel, { color }]} numberOfLines={1}>{RESOURCE_LABELS[resource] ?? resource}</Text>
  </View>;
}

// --- The build tree -------------------------------------------------------------------------------------------------

// What an offer gives, as small coloured pills ("+2" in the resource's colour), or what it is (a roof, 2×2...).
function Gives({ offer }) {
  const list = Object.entries(offer.gives).filter(([, v]) => v > 0);
  if (!list.length) return <Text style={styles.givesPlain} numberOfLines={1}>{offer.needed ? "Needed for the launch" : getBuildingType(offer.type).icon ?? (offer.upgrade ? "Upgrade" : " ")}</Text>;
  return <View style={styles.givesRow}>{list.map(([key, value]) => <View key={key} style={styles.givesPill}>
    <View style={[styles.givesDot, { backgroundColor: RESOURCE_COLORS[key] ?? SPACE_CADET.white }]} />
    <Text style={styles.givesText}>{offer.upgrade ? "" : "+"}{value} {RESOURCE_LABELS[key]?.toLowerCase() ?? key}</Text>
  </View>)}</View>;
}

// The line at the foot of a card: built, to build, or what it still needs.
function cardState(offer, level) {
  const many = offer.max > 1 ? ` ${offer.built}/${offer.max}` : "";
  if (offer.state === "done") return { text: `✓ ${offer.upgrade ? "Upgraded" : "Built"}${many}`, tone: "done" };
  if (offer.state === "available") return { text: `${offer.upgrade ? "Upgrade" : "Build"}${many}`, tone: "ready" };
  if (offer.state === "full") return { text: "Every roof is taken", tone: "off" };
  if (offer.state === "moving") return { text: "Place the moved buildings first", tone: "off" };
  const crew = offer.missing.find((m) => m.kind === "crew");
  if (crew && level.open) return { text: `${crew.need - crew.have} more astronaut${crew.need - crew.have > 1 ? "s" : ""} awake`, tone: "crew" };
  const wants = needs(offer.missing);
  return { text: wants ? `Needs ${wants}` : level.open ? "No room left" : "Later", tone: "off" };
}

function OfferCard({ offer, level, planet, width, selected, noCrew, onPress, onWake }) {
  const state = cardState(offer, level);
  const dim = state.tone === "off" || state.tone === "crew";
  return <Pressable onPress={onPress} style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
    <LinearGradient colors={selected ? [ACCENT, ACCENT] : ["rgba(214,92,255,0.75)", "rgba(92,200,255,0.65)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.cardRim, dim && styles.cardDim]}>
      <LinearGradient colors={["#1d1030", "#0b0714"]} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.card}>
        {offer.needed ? <Text style={styles.star}>★</Text> : null}
        {buildingImage(planet, offer.key, width - 26)}
        <Text style={styles.cardName} numberOfLines={1}>{offer.upgrade ? "↑ " : ""}{offer.name}</Text>
        <Gives offer={offer} />
        <View style={[styles.cardFoot, state.tone === "ready" && styles.cardFootReady, state.tone === "done" && styles.cardFootDone]}>
          <Text style={[styles.cardFootText, state.tone === "ready" && styles.cardFootTextReady, state.tone === "done" && styles.cardFootTextDone, state.tone === "crew" && styles.cardFootTextCrew]} numberOfLines={1}>{state.text}</Text>
        </View>
        {noCrew ? <Pressable onPress={tap(onWake)} style={({ pressed }) => [styles.noCrew, pressed && styles.pressed]}>
          <Text style={styles.noCrewText}>No {noCrew} yet · Wake up</Text>
        </Pressable> : null}
      </LinearGradient>
    </LinearGradient>
  </Pressable>;
}

// The branches: from the middle out to the two columns, or back from them to the middle.
function Branches({ width, merge = false, height = 26 }) {
  const mid = width / 2;
  const left = (width - GAP) / 4;
  const right = width - left;
  const d = merge
    ? `M ${left} 0 C ${left} ${height * 0.7}, ${mid} ${height * 0.3}, ${mid} ${height} M ${right} 0 C ${right} ${height * 0.7}, ${mid} ${height * 0.3}, ${mid} ${height}`
    : `M ${mid} 0 C ${mid} ${height * 0.7}, ${left} ${height * 0.3}, ${left} ${height} M ${mid} 0 C ${mid} ${height * 0.7}, ${right} ${height * 0.3}, ${right} ${height}`;
  return <Svg width={width} height={height}><Path d={d} stroke="rgba(170,140,255,0.45)" strokeWidth={2} fill="none" /></Svg>;
}
const Trunk = ({ height = 16 }) => <View style={[styles.trunk, { height }]} />;

// The crew a level waits for: one more awake (and who can be woken), or room for one more.
function crewNote(level, status) {
  if (!level.open) return null;
  const short = Math.max(0, ...level.offers.filter((o) => o.state !== "done").flatMap((o) => o.missing.filter((m) => m.kind === "crew").map((m) => m.need - m.have)));
  if (!short) return null;
  const asleep = status.crew.asleep[0];
  return asleep
    ? { text: `${short} more astronaut${short > 1 ? "s" : ""} awake to go on`, action: `Wake up the ${roleName(asleep.role)}` }
    : { text: `${short} more astronaut${short > 1 ? "s" : ""} needed: build what brings room for the crew`, action: null };
}

function BuildTab({ status, planet, width, selected, onSelect, onNotYet }) {
  const launchDone = status.checklist.filter((c) => c.done).length;
  const need = Object.fromEntries(status.checklist.filter((c) => c.kind !== "building" && c.kind !== "crew").map((c) => [c.kind, c.need]));
  const column = Math.floor((width - PAD * 2 - GAP) / 2) - 1;
  const tree = getTree(planet);
  const vehicle = status.vehicle;
  // Who sleeps next, and the building of theirs that stands (it has no one yet).
  const next = status.crew.asleep[0];
  const nextHome = next ? status.offers.find((o) => o.built > 0 && (CREW_ROLES[next.role] ?? []).includes(o.type))?.key : null;
  const what = DECORATION_NAMES[status.decorationKind] ?? "decorations";
  const cardOf = (offer, level, w = column) => <OfferCard key={offer.key} offer={offer} level={level} planet={planet} width={w} selected={selected === offer.key}
    noCrew={offer.key === nextHome ? roleName(next.role) : null} onWake={() => station.wake()}
    onPress={tap(() => (offer.state === "available" ? onSelect(offer) : onNotYet(offer, level)))} />;
  const lastLevel = status.levels.length - 1;

  return <View>
    {status.traits.length ? <View style={styles.traits}>{status.traits.map((trait) => <Text key={trait} style={styles.trait}>{trait}</Text>)}</View> : null}
    <View style={styles.rings}>
      {status.resources.map((key) => <ResourceRing key={key} resource={key} have={status.totals[key] ?? 0} need={need[key] ?? 0} />)}
    </View>
    <View style={styles.launchRow}>
      <View style={styles.launchBar}><View style={[styles.launchFill, { width: `${(100 * launchDone) / Math.max(1, status.checklist.length)}%` }]} /></View>
      <Text style={styles.launchText}>Launch {launchDone}/{status.checklist.length}</Text>
    </View>
    {next && !nextHome ? <Pressable onPress={tap(() => station.wake())} style={({ pressed }) => [styles.note, pressed && styles.pressed]}>
      <Text style={styles.noteText}>A {roleName(next.role)} is asleep · <Text style={styles.noteAction}>Wake up</Text></Text>
    </Pressable> : null}

    {/* The tree: from the base's first building, level by level, to the vehicle. */}
    <View style={styles.startNode}>
      {buildingImage(planet, tree.start, 64)}
      <View style={styles.startText}>
        <Text style={styles.startName}>{keyName(tree.start)}</Text>
        <Text style={styles.startSub}>Where the base begins</Text>
      </View>
    </View>
    {status.levels.map((level, index) => {
      const offers = level.offers.filter((o) => !(index === lastLevel && o.key === vehicle));
      const finale = index === lastLevel ? level.offers.find((o) => o.key === vehicle) : null;
      const locked = !level.open;
      const note = crewNote(level, status);
      return <View key={level.name}>
        <Trunk />
        <View style={[styles.levelHead, locked && styles.levelLocked]}>
          <Text style={styles.levelNumber}>{index + 1}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.levelName}>{level.name}</Text>
            <Text style={styles.levelState} numberOfLines={2}>{locked ? `Opens with ${unlockText(level, index)}` : level.offers.every((o) => o.state === "done" || o.state === "full") ? "Complete" : `${level.builds} built`}</Text>
          </View>
        </View>
        {note ? <Pressable disabled={!note.action} onPress={tap(() => station.wake())} style={({ pressed }) => [styles.note, styles.noteCrew, pressed && styles.pressed]}>
          <Text style={styles.noteText}>{note.text}{note.action ? <Text style={styles.noteAction}> · {note.action}</Text> : null}</Text>
        </Pressable> : null}
        {offers.length ? <>
          {offers.length > 1 ? <Branches width={width - PAD * 2} /> : <Trunk height={14} />}
          <View style={[styles.grid, locked && styles.levelLocked]}>{offers.map((offer) => cardOf(offer, level))}</View>
          {finale || index < lastLevel ? (offers.length > 1 ? <Branches width={width - PAD * 2} merge /> : <Trunk height={14} />) : null}
        </> : null}
        {finale ? <View style={styles.finale}>{cardOf(finale, level, column * 1.25)}</View> : null}
      </View>;
    })}
    {status.decorations ? <Pressable disabled={status.moving > 0 || !!status.flight} onPress={tap(() => station.clear())} style={({ pressed }) => [styles.action, styles.clear, pressed && styles.pressed]}>
      <Text style={styles.actionText}>Clear {what} ({status.decorations} tile{status.decorations > 1 ? "s" : ""})</Text>
    </Pressable> : null}
  </View>;
}

// --- The crew -------------------------------------------------------------------------------------------------------------

function CrewTab({ status, crew, planet }) {
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState("");
  const { awake, asleep } = status.crew;
  return <View>
    <Text style={styles.paragraph}><Text style={styles.strong}>{awake}</Text> awake{asleep.length ? ` · ${asleep.length} asleep (wake them from Build)` : ""}</Text>
    {crew.map((member) => <View key={member.id} style={[styles.crewRow, member.asleep && styles.crewAsleep]}>
      <Picture id={`c|${planet}|${JSON.stringify(member.look)}`} draw={(renderer) => crewPicture(renderer, planet, member.look)} size={64} style={styles.crewPortrait} />
      {editing === member.id
        ? <TextInput autoFocus value={text} onChangeText={setText} maxLength={15} placeholder={member.label} placeholderTextColor={SPACE_CADET.textTertiary} style={styles.nameInput}
            onSubmitEditing={() => { station.rename(member.id, text); setEditing(null); }} onBlur={() => { station.rename(member.id, text); setEditing(null); }} />
        : <Pressable style={styles.crewText} onPress={tap(() => { setEditing(member.id); setText(member.name ?? ""); })}>
            <Text style={styles.crewName}>{member.name || member.label}</Text>
            <Text style={styles.crewRole}>{roleName(member.role)}{member.watch ? " · night watch" : ""}{member.asleep ? " · asleep" : ""}</Text>
            <Text style={styles.crewHint}>Tap to rename</Text>
          </Pressable>}
      <Text style={styles.crewNumber}>#{member.n}</Text>
    </View>)}
  </View>;
}

// --- The developer's tab (for now) ------------------------------------------------------------------------------------

function DevTab({ planet }) {
  const [busy, setBusy] = useState(null);
  const run = (name, action) => async () => {
    if (busy) return;
    void triggerSelectionHaptic();
    setBusy(name);
    try { await action(); } finally { setBusy(null); }
  };
  const Button = ({ name, label, action }) => <Pressable onPress={run(name, action)} style={({ pressed }) => [styles.devButton, busy === name && styles.devBusy, pressed && styles.pressed]}>
    <Text style={styles.actionText}>{busy === name ? "…" : label}</Text>
  </Pressable>;
  return <View>
    <Text style={styles.devLabel}>THIS PLANET</Text>
    <View style={styles.devRow}>
      <Button name="full" label="Build everything" action={() => station.devFill(1)} />
      <Button name="half" label="About half" action={() => station.devFill(0.5)} />
      <Button name="start" label="Start over" action={() => station.devRestart()} />
    </View>
    <Text style={styles.devLabel}>START OVER ON</Text>
    <View style={styles.devRow}>
      {ROUTE.map((id) => <Pressable key={id} onPress={run(id, () => station.devRestart(id))} style={({ pressed }) => [styles.chip, id === planet && styles.chipOn, busy === id && styles.devBusy, pressed && styles.pressed]}>
        <Text style={[styles.chipText, id === planet && styles.chipTextOn]}>{getPlanet(id).name}</Text>
      </Pressable>)}
    </View>
  </View>;
}

// --- The sheet's surface: liquid glass where there is (iOS 26), a blur elsewhere ------------------------------------------

function SheetSurface() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.surface]}>
    <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
    <View style={[StyleSheet.absoluteFill, styles.surfaceShade]} />
    {GlassView ? <GlassView glassEffectStyle="regular" colorScheme="dark" tintColor="rgba(0,0,0,0.25)" style={StyleSheet.absoluteFill} /> : null}
  </View>;
}

// The Base page, over the island grown to full screen (StationLayer): a bar on top (back, the planet, the zoom), the
// game's messages, the flight's button when there is one, and a sheet of glass (open by default on Build; dragged by
// its top) with three tabs: Build (the resources and the tree of what can be built), Crew, Dev. Choosing a building
// brings the camera to where it will stand (it shows there, see-through) and asks to confirm. `insets`: the screen's
// safe margins (status bar, home indicator).
export function BaseScreen({ onClose, onSheetChange, insets = { top: 0, bottom: 0 } }) {
  const { height, width } = useWindowDimensions();
  const { status, crew, message, yard, nameField, planet, phase } = useStation();
  // The zoom button: the zoom now (1x: the whole island), a tap for the next level (ZOOM_LEVELS), back to 1x.
  const [zoom, setZoom] = useState("1");
  useEffect(() => {
    const timer = setInterval(() => {
      const z = station.zoomLevel();
      const level = ZOOM_LEVELS.find((l) => Math.abs(l - z) < 0.06);
      const now = String(level ?? Math.round(z * 10) / 10);
      setZoom((was) => (was === now ? was : now));
    }, 250);
    return () => clearInterval(timer);
  }, []);
  const [tab, setTab] = useState("build");
  const [snap, setSnap] = useState("open");
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const heights = { peek: HANDLE + TAB_BAR + insets.bottom, open: Math.round(height * SHEET.open) + insets.bottom, full: Math.round(height * SHEET.full) + insets.bottom };
  const sheet = useSharedValue(heights.open);
  const dragFrom = useSharedValue(0);
  const scale = station.frame ? station.frame.width / width : 1;
  const flight = status?.flight ?? null;
  const open = snap !== "peek";

  useEffect(() => {
    sheet.value = withTiming(heights[snap], { duration: 320, easing: Easing.out(Easing.cubic) });
    onSheetChange?.(heights[snap] + (selected ? 110 : 0));
  }, [snap, selected, height]); // eslint-disable-line react-hooks/exhaustive-deps
  // In flight, the sheet steps down to its tabs: the show takes the screen.
  useEffect(() => { if (flight) setSnap("peek"); }, [!!flight]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { station.hover(null); station.preview(null); }, []);
  useEffect(() => { if (message) say(message); }, [message]); // eslint-disable-line react-hooks/exhaustive-deps

  function say(text) {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }
  function chooseTab(key) {
    setTab(key);
    if (!open) setSnap("open");
  }
  // Dragging the sheet by its top: it follows the finger, then settles on the nearest height (a flick goes on).
  const drag = Gesture.Pan().activeOffsetY([-6, 6]).onBegin(() => { dragFrom.value = sheet.value; }).onUpdate((event) => {
    sheet.value = Math.min(heights.full, Math.max(heights.peek, dragFrom.value - event.translationY));
  }).onEnd((event) => {
    const goal = sheet.value - event.velocityY * 0.18;
    const names = ["peek", "open", "full"];
    let best = names[0];
    for (const name of names) if (Math.abs(heights[name] - goal) < Math.abs(heights[best] - goal)) best = name;
    sheet.value = withTiming(heights[best], { duration: 280, easing: Easing.out(Easing.cubic) });
    runOnJS(setSnap)(best);
  });
  // Where the chosen spot is brought: between the top bar and the confirm card.
  const focusY = ((insets.top + TOP_BAR + 20 + height - heights.peek - 130) / 2) * scale;
  function select(offer) {
    setSelected(offer.key);
    setSnap("peek");
    station.hover(offer.key);
    void station.preview(offer.key);
    void station.focusOn(offer.key, { zoom: 1.9, y: focusY });
  }
  function unselect() {
    setSelected(null);
    station.hover(null);
    void station.preview(null);
    void station.reframe("base", 480);
  }
  async function confirm() {
    const result = await station.build(selected);
    if (result?.ok) {
      void triggerSuccessHaptic();
      setSelected(null);
      setTimeout(() => { void station.reframe("base", 700); }, 1300);
    } else {
      void triggerErrorHaptic();
      say("It cannot be built right now.");
    }
  }
  function notYet(offer, level) {
    say(`${offer.name}: ${cardState(offer, level).text}.`);
  }
  const chosen = selected && status ? status.offers.find((offer) => offer.key === selected) : null;

  const sheetStyle = useAnimatedStyle(() => ({ height: sheet.value }));
  const aboveSheet = useAnimatedStyle(() => ({ bottom: sheet.value + 14 }));
  const planetName = planet ? getPlanet(planet).name.toUpperCase() : "";
  const showYard = yard && !yard.quiet && (yard.chips.length || yard.actions.length);
  // The flight's button, on the island's screen: leave when the launch is ready, land once cruising.
  const cruising = flight && flight.phase === "cruise" && !flight.landing;
  const canFly = !flight && status?.ready && status?.next && !status?.moving;
  const flightButton = cruising ? `Land on ${flight.to}` : canFly ? `Fly to ${getPlanet(status.next).name}` : null;
  const flightNote = flight && !cruising ? (flight.phase === "land" ? `Landing on ${flight.to}…` : `Taking off for ${flight.to}…`) : null;

  // (zIndex 3: above the island's touch layer, StationLayer.js.)
  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 3 }]}>
    <Animated.View entering={FadeIn.duration(300).delay(150)} exiting={FadeOut.duration(150)} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View style={[styles.topBar, { marginTop: insets.top }]}>
        <Pressable accessibilityLabel="Back" hitSlop={12} onPress={tap(onClose)} style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}><BackArrowIcon color={SPACE_CADET.white} /></Pressable>
        <Text style={styles.planet}>{planetName}</Text>
        <Pressable accessibilityLabel={`Zoom ${zoom}x`} hitSlop={12} onPress={tap(() => { void station.zoomStep(); })} style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}>
          <Text style={styles.zoomText}>{zoom}×</Text>
        </Pressable>
      </View>
      {phase !== "ready" ? <Text style={styles.loading}>Loading the station…</Text> : null}
      {toast ? <Animated.View key={toast} entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} pointerEvents="none" style={[styles.toast, { top: insets.top + TOP_BAR + 6 }]}><Text style={styles.toastText}>{toast}</Text></Animated.View> : null}

      {nameField ? <View style={[styles.nameField, { top: insets.top + TOP_BAR + 50 }]}>
        <TextInput autoFocus value={nameField.value} onChangeText={station.setNameField} maxLength={15} placeholder={nameField.placeholder} placeholderTextColor={SPACE_CADET.textTertiary} style={styles.nameFieldInput} onSubmitEditing={() => station.stopNaming(true)} />
        <Pressable onPress={tap(() => station.stopNaming(true))} style={styles.nameFieldDone}><Text style={styles.actionText}>Done</Text></Pressable>
      </View> : null}

      {showYard ? <Animated.View style={[styles.yard, aboveSheet]}>
        <Text style={styles.yardHint} numberOfLines={2}>{yard.hint}</Text>
        <View style={styles.yardChips}>
          {yard.actions.map((action) => <Pressable key={action.name} onPress={tap(() => station.command(action.name))} style={styles.chip}><Text style={styles.chipText}>{action.label}</Text></Pressable>)}
          {yard.chips.map((chip) => <Pressable key={chip.id} onPress={tap(() => station.placeWaiting(chip.id))} style={styles.chip}><Text style={styles.chipText}>{chip.label}</Text></Pressable>)}
        </View>
      </Animated.View> : null}

      {chosen ? <Animated.View entering={FadeIn.duration(220)} style={[styles.confirm, aboveSheet]}>
        <View style={styles.confirmText}>
          <Text style={styles.confirmName}>{chosen.name}</Text>
          <Text style={styles.confirmGives}>It will stand on the lit tiles</Text>
        </View>
        <Pressable onPress={tap(unselect)} style={({ pressed }) => [styles.action, pressed && styles.pressed]}><Text style={styles.actionText}>Cancel</Text></Pressable>
        <Pressable onPress={() => { void confirm(); }} style={({ pressed }) => [styles.primarySmall, pressed && styles.pressed]}><Text style={styles.primaryText}>{chosen.upgrade ? "Upgrade" : "Build"}</Text></Pressable>
      </Animated.View> : null}

      {!chosen && (flightButton || flightNote) ? <Animated.View entering={FadeIn.duration(260)} exiting={FadeOut.duration(200)} style={[styles.flight, aboveSheet]}>
        {flightButton
          ? <Pressable onPress={tap(() => station.fly())} style={({ pressed }) => [styles.flightButton, pressed && styles.pressed]}><Text style={styles.primaryText}>{flightButton}</Text></Pressable>
          : <Text style={styles.flightNote}>{flightNote}</Text>}
      </Animated.View> : null}

      <Animated.View style={[styles.sheet, sheetStyle]}>
        <SheetSurface />
        <GestureDetector gesture={drag}>
          <View>
            <View style={styles.handleRow}><View style={styles.handle} /></View>
            <View style={styles.tabs}>
              {TABS.map((entry) => <Pressable key={entry.key} onPress={tap(() => chooseTab(entry.key))} style={[styles.tab, tab === entry.key && open && styles.tabOn]}>
                <Text style={[styles.tabText, tab === entry.key && open && styles.tabTextOn]}>{entry.label}</Text>
              </Pressable>)}
            </View>
          </View>
        </GestureDetector>
        {open && status ? <ScrollView style={styles.sheetBody} contentContainerStyle={[styles.sheetContent, { paddingBottom: 30 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          {tab === "build" ? <BuildTab status={status} planet={planet} width={width} selected={selected} onSelect={select} onNotYet={notYet} /> : null}
          {tab === "crew" ? <CrewTab status={status} crew={crew} planet={planet} /> : null}
          {tab === "dev" ? <DevTab planet={planet} /> : null}
        </ScrollView> : null}
      </Animated.View>
    </Animated.View>
  </View>;
}

const glass = { backgroundColor: "rgba(12,12,16,0.82)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.16)" };
const styles = StyleSheet.create({
  topBar: { height: TOP_BAR, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  roundButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", ...glass },
  planet: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 14, letterSpacing: 6 },
  zoomText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold", fontSize: 13, letterSpacing: 0.5 },
  loading: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 12, textAlign: "center", marginTop: 8 },
  toast: { position: "absolute", alignSelf: "center", maxWidth: "86%", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, ...glass },
  toastText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 12.5, lineHeight: 17, textAlign: "center" },
  nameField: { position: "absolute", left: 24, right: 24, flexDirection: "row", gap: 8, padding: 8, borderRadius: 18, ...glass },
  nameFieldInput: { flex: 1, color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15, paddingHorizontal: 10 },
  nameFieldDone: { paddingHorizontal: 14, justifyContent: "center" },
  yard: { position: "absolute", left: 16, right: 16, padding: 12, borderRadius: 18, gap: 8, ...glass },
  yardHint: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  yardChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: "center", borderWidth: 1, borderColor: SPACE_CADET.borderDefault },
  chipOn: { borderColor: ACCENT, backgroundColor: "rgba(143,211,255,0.12)" },
  chipText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  chipTextOn: { color: ACCENT },
  confirm: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", gap: 8, padding: 14, borderRadius: 22, ...glass, borderColor: "rgba(143,211,255,0.45)" },
  confirmText: { flex: 1 },
  confirmName: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 20 },
  confirmGives: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 11, marginTop: 3 },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.18)", borderBottomWidth: 0 },
  surface: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden" },
  surfaceShade: { backgroundColor: "rgba(10,8,18,0.42)" },
  handleRow: { height: HANDLE, alignItems: "center", justifyContent: "center" },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.4)", marginTop: 6 },
  flight: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  flightButton: { height: 52, paddingHorizontal: 28, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.white, shadowColor: "#8FD3FF", shadowOpacity: 0.6, shadowRadius: 18, shadowOffset: { width: 0, height: 0 } },
  flightNote: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13, letterSpacing: 0.4 },
  tabs: { height: TAB_BAR, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 6 },
  tab: { flex: 1, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tabOn: { backgroundColor: "rgba(255,255,255,0.12)" },
  tabText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 14 },
  tabTextOn: { color: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold" },
  sheetBody: { flex: 1 },
  sheetContent: { paddingHorizontal: PAD, paddingBottom: 30 },
  traits: { gap: 3, marginBottom: 12 },
  trait: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12, lineHeight: 17 },
  rings: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: 10 },
  ring: { alignItems: "center", width: 58 },
  ringMiddle: { alignItems: "center", justifyContent: "center", flexDirection: "row" },
  ringValue: { fontFamily: "Nunito-Light", fontSize: 17 },
  ringNeed: { color: SPACE_CADET.textTertiary, fontFamily: "Nunito-Light", fontSize: 11, marginTop: 4 },
  ringLabel: { fontFamily: "Gontserrat-Regular", fontSize: 10, marginTop: 4, letterSpacing: 0.3 },
  launchRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  launchBar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" },
  launchFill: { height: 6, borderRadius: 3, backgroundColor: ACCENT },
  launchText: { color: ACCENT, fontFamily: "Gontserrat-SemiBold", fontSize: 11, letterSpacing: 0.6 },
  note: { marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: "rgba(143,211,255,0.08)", borderWidth: 1, borderColor: "rgba(143,211,255,0.25)" },
  noteCrew: { marginTop: 8, marginBottom: 2 },
  noteText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12, lineHeight: 17 },
  noteAction: { color: ACCENT, fontFamily: "Gontserrat-SemiBold" },
  startNode: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, alignSelf: "center", paddingVertical: 6, paddingLeft: 6, paddingRight: 18, borderRadius: 40, backgroundColor: "rgba(255,255,255,0.05)", borderWidth: 1, borderColor: "rgba(170,140,255,0.35)" },
  startText: {},
  startName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 14 },
  startSub: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, marginTop: 2 },
  trunk: { width: 2, alignSelf: "center", backgroundColor: "rgba(170,140,255,0.45)" },
  levelHead: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.05)" },
  levelLocked: { opacity: 0.5 },
  levelNumber: { width: 24, height: 24, borderRadius: 12, textAlign: "center", lineHeight: 24, overflow: "hidden", color: SPACE_CADET.black, backgroundColor: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold", fontSize: 11 },
  levelName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  levelState: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, marginTop: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: GAP },
  finale: { alignItems: "center" },
  cardRim: { borderRadius: 24, padding: 1.5 },
  cardDim: { opacity: 0.6 },
  card: { borderRadius: 22.5, alignItems: "center", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 12 },
  star: { position: "absolute", top: 8, right: 12, zIndex: 2, color: "#FFD45C", fontSize: 13 },
  pictureWaiting: { flex: 1, margin: 22, borderRadius: 60, backgroundColor: "rgba(255,255,255,0.04)" },
  cardName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 14, marginTop: 2 },
  givesRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 4, marginTop: 6 },
  givesPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, height: 20, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.06)" },
  givesDot: { width: 6, height: 6, borderRadius: 3 },
  givesText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 10.5 },
  givesPlain: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10.5, marginTop: 6 },
  cardFoot: { alignSelf: "stretch", marginTop: 10, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.14)", backgroundColor: "rgba(255,255,255,0.04)" },
  cardFootReady: { borderColor: "rgba(143,211,255,0.6)", backgroundColor: "rgba(143,211,255,0.12)" },
  cardFootDone: { borderColor: "rgba(139,227,107,0.4)" },
  cardFootText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 11, paddingHorizontal: 8 },
  cardFootTextReady: { color: ACCENT, fontFamily: "Gontserrat-SemiBold", fontSize: 12.5 },
  cardFootTextDone: { color: DONE },
  cardFootTextCrew: { color: "#FFD45C" },
  noCrew: { marginTop: 8, paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: "center", backgroundColor: "rgba(255,212,92,0.12)", borderWidth: 1, borderColor: "rgba(255,212,92,0.45)" },
  noCrewText: { color: "#FFD45C", fontFamily: "Gontserrat-SemiBold", fontSize: 10.5 },
  clear: { marginTop: 22, alignSelf: "center" },
  paragraph: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13, lineHeight: 19, marginBottom: 8 },
  strong: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 16 },
  crewRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: SPACE_CADET.borderDefault },
  crewAsleep: { opacity: 0.45 },
  crewPortrait: { borderRadius: 18, backgroundColor: "rgba(255,255,255,0.05)" },
  crewText: { flex: 1 },
  crewName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  crewRole: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 11.5, marginTop: 2, textTransform: "capitalize" },
  crewHint: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, marginTop: 3 },
  crewNumber: { color: SPACE_CADET.textTertiary, fontFamily: "Nunito-Light", fontSize: 14 },
  nameInput: { flex: 1, color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 14, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: ACCENT },
  devLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8, marginTop: 14, marginBottom: 10 },
  devRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  devButton: { height: 40, paddingHorizontal: 14, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(143,211,255,0.4)", backgroundColor: "rgba(143,211,255,0.06)" },
  devBusy: { opacity: 0.5 },
  primarySmall: { height: 40, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.white },
  primaryText: { color: SPACE_CADET.black, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  action: { height: 38, paddingHorizontal: 14, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: SPACE_CADET.borderDefault },
  actionText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 13 },
  pressed: { transform: [{ scale: 0.96 }] },
});
