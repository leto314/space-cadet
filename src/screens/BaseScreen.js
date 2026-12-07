import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, FadeIn, FadeOut, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AlphaType, ColorType, ImageFormat, Skia } from "@shopify/react-native-skia";

import { BackArrowIcon, ChevronIcon, FitIcon } from "../components/NavIcons";
import { getPlanet, parseKey, ROUTE } from "../station/engine/index.js";
import { checklistLine, DECORATION_NAMES, gives, levelState, offerLine, RESOURCE_COLORS, RESOURCE_LABELS, unlockText, wakeLabel } from "../station/native/journeyText";
import { station, useStation } from "../station/native/stationStore";
import { buildingPicture } from "../station/native/thumbnails";
import { SPACE_CADET } from "../theme/spaceCadet";
import { triggerErrorHaptic, triggerSelectionHaptic, triggerSuccessHaptic } from "../utils/haptics";

const TABS = [{ key: "build", label: "Build" }, { key: "crew", label: "Crew" }, { key: "journey", label: "Journey" }];
const TAB_BAR = 60;
const HANDLE = 22;
// The sheet's heights (share of the screen): open by default on Build, pulled up further, or down to its tabs.
export const SHEET = { open: 0.38, full: 0.62 };
const TOP_BAR = 64;
const ACCENT = "#8FD3FF";
const tap = (action) => () => { void triggerSelectionHaptic(); action(); };

// A building on its piece of island (thumbnails.js), shown as a plain image: its pixels are encoded once to a
// PNG (by Skia, no canvas) and kept. (A Skia canvas per card was a GPU surface each: on the web, one WebGL
// context each, and past the browser's limit the island's own context was lost.)
const pictureUris = new Map();
function pictureUri(planet, offerKey) {
  const id = `${planet}|${offerKey}`;
  if (!pictureUris.has(id)) {
    const renderer = station.instance?.view.renderer;
    if (!renderer) return Promise.reject(new Error("The station is not ready"));
    pictureUris.set(id, buildingPicture(renderer, planet, offerKey).then((picture) => {
      const image = Skia.Image.MakeImage({ width: picture.width, height: picture.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }, Skia.Data.fromBytes(picture.data), picture.width * 4);
      return `data:image/png;base64,${image.encodeToBase64(ImageFormat.PNG, 100)}`;
    }));
    pictureUris.get(id).catch(() => pictureUris.delete(id));
  }
  return pictureUris.get(id);
}

function BuildingPicture({ planet, offerKey, size }) {
  const [uri, setUri] = useState(null);
  useEffect(() => {
    let alive = true;
    pictureUri(planet, offerKey).then((next) => { if (alive) setUri(next); }).catch(() => {});
    return () => { alive = false; };
  }, [planet, offerKey]);
  return <View style={{ width: size, height: size }}>
    {uri ? <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}><Image source={{ uri }} style={{ width: size, height: size }} resizeMode="contain" /></Animated.View> : <View style={styles.pictureWaiting} />}
  </View>;
}

function OfferCard({ offer, level, planet, selected, onPress }) {
  const available = offer.state === "available";
  const done = offer.state === "done";
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.card, selected && styles.cardSelected, !available && !done && styles.cardDim, pressed && styles.pressed]}>
    {offer.needed ? <View style={styles.star}><Text style={styles.starText}>★</Text></View> : null}
    <BuildingPicture planet={planet} offerKey={offer.key} size={104} />
    <Text style={styles.cardName} numberOfLines={1}>{offer.upgrade ? "↑ " : ""}{offer.name}</Text>
    <Text style={styles.cardGives} numberOfLines={1}>{gives(offer)}</Text>
    <Text style={[styles.cardState, available && styles.cardStateReady, done && styles.cardStateDone]} numberOfLines={2}>{offerLine(offer, level)}</Text>
  </Pressable>;
}

function BuildTab({ status, planet, selected, onSelect, onNotYet }) {
  const done = status.checklist.filter((c) => c.done).length;
  return <View>
    <View style={styles.resources}>
      {status.resources.map((key) => <View key={key} style={styles.resource}>
        <View style={[styles.resourceDot, { backgroundColor: RESOURCE_COLORS[key] ?? SPACE_CADET.white }]} />
        <Text style={styles.resourceText}>{RESOURCE_LABELS[key] ?? key} <Text style={styles.resourceValue}>{status.totals[key] ?? 0}</Text></Text>
      </View>)}
      <View style={styles.launch}><Text style={styles.launchText}>Launch {done}/{status.checklist.length}</Text></View>
    </View>
    {status.levels.map((level, index) => {
      const state = levelState(level);
      return <View key={level.name} style={[styles.level, state === "locked" && styles.levelLocked]}>
        <View style={styles.levelHead}>
          <Text style={styles.levelNumber}>{index + 1}</Text>
          <Text style={styles.levelName}>{level.name}</Text>
          <Text style={styles.levelState} numberOfLines={1}>{state === "locked" ? `🔒 ${unlockText(level, index)}` : state === "complete" ? "✓ complete" : `${level.builds} built`}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
          {level.offers.map((offer) => <OfferCard key={offer.key} offer={offer} level={level} planet={planet} selected={selected === offer.key}
            onPress={tap(() => (offer.state === "available" ? onSelect(offer) : onNotYet(offer, level)))} />)}
        </ScrollView>
      </View>;
    })}
  </View>;
}

function CrewTab({ status, crew }) {
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState("");
  const { awake, asleep } = status.crew;
  return <View>
    <View style={styles.rowBetween}>
      <Text style={styles.paragraph}><Text style={styles.strong}>{awake}</Text> awake{asleep.length ? ` · ${asleep.length} asleep` : ""}</Text>
      <Pressable disabled={!asleep.length} onPress={tap(() => station.wake())} style={({ pressed }) => [styles.action, !asleep.length && styles.actionOff, pressed && styles.pressed]}>
        <Text style={[styles.actionText, !asleep.length && styles.actionTextOff]}>{wakeLabel(asleep)}</Text>
      </Pressable>
    </View>
    {crew.map((member) => <View key={member.id} style={styles.crewRow}>
      <View style={styles.crewBadge}><Text style={styles.crewBadgeText}>{member.n}</Text></View>
      {editing === member.id
        ? <TextInput autoFocus value={text} onChangeText={setText} maxLength={15} placeholder={member.label} placeholderTextColor={SPACE_CADET.textTertiary} style={styles.nameInput}
            onSubmitEditing={() => { station.rename(member.id, text); setEditing(null); }} onBlur={() => { station.rename(member.id, text); setEditing(null); }} />
        : <Pressable style={styles.crewText} onPress={tap(() => { setEditing(member.id); setText(member.name ?? ""); })}>
            <Text style={styles.crewName}>{member.name || member.label}</Text>
            <Text style={styles.crewRole}>{member.role}{member.watch ? " · night watch" : ""} · tap to rename</Text>
          </Pressable>}
    </View>)}
  </View>;
}

function JourneyTab({ status }) {
  const here = ROUTE.indexOf(status.planet);
  const vehicle = useMemo(() => parseKey(status.vehicle).type, [status.vehicle]);
  const flight = status.flight;
  const cruising = flight && flight.phase === "cruise" && !flight.landing;
  const canFly = !flight && status.ready && status.next && !status.moving;
  const what = DECORATION_NAMES[status.decorationKind] ?? "decorations";
  return <View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.route}>
      {ROUTE.map((id, index) => <View key={id} style={styles.routeStop}>
        <View style={[styles.routeDot, index < here && styles.routeDotDone, index === here && styles.routeDotHere]} />
        <Text style={[styles.routeName, index === here && styles.routeNameHere]}>{getPlanet(id).name}</Text>
      </View>)}
    </ScrollView>
    {status.traits.length ? <View style={styles.traits}>{status.traits.map((trait) => <Text key={trait} style={styles.trait}>· {trait}</Text>)}</View> : null}
    <Text style={styles.sectionTitle}>{status.next ? `To fly to ${getPlanet(status.next).name}` : status.onRoute ? "The end of the journey" : "Not on the journey"}</Text>
    <Text style={styles.paragraph}>{status.checklist.filter((c) => !c.done).map(checklistLine).join(" · ") || `Everything is ready: the ${vehicle.replace(/-/g, " ")} can leave.`}</Text>
    <Pressable disabled={!(canFly || cruising)} onPress={tap(() => station.fly())} style={({ pressed }) => [styles.primary, !(canFly || cruising) && styles.primaryOff, pressed && styles.pressed]}>
      <Text style={[styles.primaryText, !(canFly || cruising) && styles.primaryTextOff]}>{flight ? (cruising ? `Land on ${flight.to}` : `On the way to ${flight.to}…`) : status.next ? `Fly to ${getPlanet(status.next).name}` : "Journey complete"}</Text>
    </Pressable>
    <Pressable disabled={!status.decorations || status.moving > 0 || !!flight} onPress={tap(() => station.clear())} style={({ pressed }) => [styles.action, styles.actionWide, (!status.decorations || flight) && styles.actionOff, pressed && styles.pressed]}>
      <Text style={[styles.actionText, (!status.decorations || flight) && styles.actionTextOff]}>{status.decorations ? `Clear ${what} (${status.decorations} tile${status.decorations > 1 ? "s" : ""})` : `No ${what} on tiles`}</Text>
    </Pressable>
  </View>;
}

// The Base page, over the island grown to full screen (StationLayer): a bar on top, the game's messages, and a
// sheet with three tabs (Build, Crew, Journey). Choosing a building brings the camera to where it will stand (lit
// up on the island) and asks to confirm.
// The Base page, over the island grown to full screen (StationLayer): a bar on top, the game's messages, the
// flight's button when there is one, and a sheet (open by default on Build; dragged by its top, or closed with its
// chevron) with three tabs. Choosing a building brings the camera to where it will stand (it shows there, see-
// through) and asks to confirm. `insets`: the screen's safe margins (status bar, home indicator).
export function BaseScreen({ onClose, onSheetChange, insets = { top: 0, bottom: 0 } }) {
  const { height, width } = useWindowDimensions();
  const { status, crew, message, yard, nameField, planet, phase } = useStation();
  // Zoomed in or moved: the button back to the whole island shows (the framing is FRAMING.base, stationStore.js).
  const [framed, setFramed] = useState(true);
  useEffect(() => {
    const timer = setInterval(() => { const now = station.isFramed(); setFramed((was) => (was === now ? was : now)); }, 300);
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
    say(`${offer.name}: ${offerLine(offer, level)}.`);
  }
  const chosen = selected && status ? status.levels.flatMap((level) => level.offers).find((offer) => offer.key === selected) : null;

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
        {framed ? <View style={styles.roundSpacer} /> : <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(180)}>
          <Pressable accessibilityLabel="Back to the whole island" hitSlop={12} onPress={tap(() => { void station.reframe("base"); })} style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}><FitIcon color={SPACE_CADET.white} /></Pressable>
        </Animated.View>}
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
          <Text style={styles.confirmGives}>{gives(chosen)} · it will stand on the lit tiles</Text>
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
        <GestureDetector gesture={drag}>
          <View>
            <View style={styles.handleRow}>
              <View style={styles.handle} />
              <Pressable accessibilityLabel={open ? "Close the menu" : "Open the menu"} hitSlop={12} onPress={tap(() => setSnap(open ? "peek" : "open"))} style={[styles.chevron, { transform: [{ rotate: open ? "90deg" : "-90deg" }] }]}>
                <ChevronIcon color={SPACE_CADET.textSecondary} size={18} />
              </Pressable>
            </View>
            <View style={styles.tabs}>
              {TABS.map((entry) => <Pressable key={entry.key} onPress={tap(() => chooseTab(entry.key))} style={[styles.tab, tab === entry.key && open && styles.tabOn]}>
                <Text style={[styles.tabText, tab === entry.key && open && styles.tabTextOn]}>{entry.label}</Text>
              </Pressable>)}
            </View>
          </View>
        </GestureDetector>
        {open && status ? <ScrollView style={styles.sheetBody} contentContainerStyle={[styles.sheetContent, { paddingBottom: 30 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          {tab === "build" ? <BuildTab status={status} planet={planet} selected={selected} onSelect={select} onNotYet={notYet} /> : null}
          {tab === "crew" ? <CrewTab status={status} crew={crew} /> : null}
          {tab === "journey" ? <JourneyTab status={status} /> : null}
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
  roundSpacer: { width: 42, height: 42 },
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
  chipText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  confirm: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", gap: 8, padding: 14, borderRadius: 22, ...glass, borderColor: "rgba(143,211,255,0.45)" },
  confirmText: { flex: 1 },
  confirmName: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 20 },
  confirmGives: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 11, marginTop: 3 },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: "hidden", ...glass, borderBottomWidth: 0 },
  handleRow: { height: HANDLE, alignItems: "center", justifyContent: "center" },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)", marginTop: 6 },
  chevron: { position: "absolute", right: 18, top: 4, width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  flight: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  flightButton: { height: 52, paddingHorizontal: 28, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.white, shadowColor: "#8FD3FF", shadowOpacity: 0.6, shadowRadius: 18, shadowOffset: { width: 0, height: 0 } },
  flightNote: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13, letterSpacing: 0.4 },
  tabs: { height: TAB_BAR, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 6 },
  tab: { flex: 1, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tabOn: { backgroundColor: "rgba(255,255,255,0.1)" },
  tabText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 14 },
  tabTextOn: { color: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold" },
  sheetBody: { flex: 1 },
  sheetContent: { paddingHorizontal: 18, paddingBottom: 30 },
  resources: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 6 },
  resource: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.05)" },
  resourceDot: { width: 7, height: 7, borderRadius: 4 },
  resourceText: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12 },
  resourceValue: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 14 },
  launch: { marginLeft: "auto", height: 28, paddingHorizontal: 10, borderRadius: 14, justifyContent: "center", borderWidth: 1, borderColor: "rgba(143,211,255,0.4)" },
  launchText: { color: ACCENT, fontFamily: "Gontserrat-SemiBold", fontSize: 11, letterSpacing: 0.6 },
  level: { marginTop: 18 },
  levelLocked: { opacity: 0.55 },
  levelHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  levelNumber: { width: 22, height: 22, borderRadius: 11, textAlign: "center", lineHeight: 22, overflow: "hidden", color: SPACE_CADET.black, backgroundColor: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold", fontSize: 11 },
  levelName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  levelState: { flex: 1, textAlign: "right", color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11 },
  cards: { gap: 10, paddingRight: 8 },
  card: { width: 132, padding: 12, borderRadius: 20, alignItems: "center", backgroundColor: "rgba(255,255,255,0.045)", borderWidth: 1, borderColor: "rgba(255,255,255,0.08)" },
  cardSelected: { borderColor: ACCENT, backgroundColor: "rgba(143,211,255,0.1)" },
  cardDim: { opacity: 0.55 },
  star: { position: "absolute", top: 8, right: 10, zIndex: 2 },
  starText: { color: "#FFD45C", fontSize: 13 },
  pictureWaiting: { flex: 1, margin: 18, borderRadius: 40, backgroundColor: "rgba(255,255,255,0.04)" },
  cardName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 13, marginTop: 6 },
  cardGives: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10.5, marginTop: 2 },
  cardState: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 10.5, marginTop: 6, textAlign: "center" },
  cardStateReady: { color: ACCENT, fontFamily: "Gontserrat-SemiBold" },
  cardStateDone: { color: "#8BE36B" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4, marginBottom: 12 },
  paragraph: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 13, lineHeight: 19 },
  strong: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 16 },
  crewRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: SPACE_CADET.borderDefault },
  crewBadge: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.08)" },
  crewBadgeText: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 14 },
  crewText: { flex: 1 },
  crewName: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 14 },
  crewRole: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 11, marginTop: 2, textTransform: "capitalize" },
  nameInput: { flex: 1, color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 14, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: ACCENT },
  route: { gap: 18, paddingVertical: 6 },
  routeStop: { alignItems: "center", gap: 6 },
  routeDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: SPACE_CADET.textTertiary },
  routeDotDone: { backgroundColor: SPACE_CADET.textSecondary, borderColor: SPACE_CADET.textSecondary },
  routeDotHere: { backgroundColor: ACCENT, borderColor: ACCENT, shadowColor: ACCENT, shadowOpacity: 0.8, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  routeName: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10.5 },
  routeNameHere: { color: SPACE_CADET.white, fontFamily: "Gontserrat-SemiBold" },
  traits: { marginTop: 10, gap: 3 },
  trait: { color: SPACE_CADET.textSecondary, fontFamily: "Gontserrat-Regular", fontSize: 12, lineHeight: 17 },
  sectionTitle: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 19, marginTop: 18, marginBottom: 6 },
  primary: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.white, marginTop: 16 },
  primaryOff: { backgroundColor: "rgba(255,255,255,0.08)" },
  primarySmall: { height: 40, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: SPACE_CADET.white },
  primaryText: { color: SPACE_CADET.black, fontFamily: "Gontserrat-Regular", fontSize: 15 },
  primaryTextOff: { color: SPACE_CADET.textTertiary },
  action: { height: 38, paddingHorizontal: 14, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: SPACE_CADET.borderDefault },
  actionWide: { marginTop: 10 },
  actionOff: { opacity: 0.45 },
  actionText: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 13 },
  actionTextOff: { color: SPACE_CADET.textTertiary },
  pressed: { transform: [{ scale: 0.96 }] },
});
