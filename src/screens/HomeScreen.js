import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { Extrapolation, interpolate, runOnJS, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { GLASS_CARDS, GlassCard } from "../components/GlassCard";
import { CARD_GLOWS, GlowCard } from "../components/GlowCard";
import { ChevronIcon } from "../components/NavIcons";
import { DebugBadge } from "../debug/DebugBadge";
import { COMPETENCES } from "../stats/formulas";
import { getPlanet } from "../station/engine/planets.js";
import { useStationValue } from "../station/native/stationStore";
import { useStats } from "../stats/useStats";
import { CATEGORY_COLORS, SPACE_CADET } from "../theme/spaceCadet";

const CARD_WIDTH = 320;
// The glass cards (the default style) are lower than the classic ones: a band, emoji on the left.
const GLASS_HEIGHT = 124;
const GLASS_EMOJI = { size: 54, left: 20 };
const CARD_GAP = 16;
const CARD_INTERVAL = CARD_WIDTH + CARD_GAP;
const REPLAY_MS = 5000;
const GIF_LOAD_TIMEOUT_MS = 6000;
const EMOJI_SIZE = 68;
const EMOJI_LEFT = 26;
const EMOJI_BOTTOM = 24 + EMOJI_SIZE; // original top(24) + size, kept fixed so bigger emojis grow upward, away from the title

const trainingCards = [
  {
    title: "Daily Training", subtitle: "Complete today's set of all 6 competencies", glow: CARD_GLOWS.training, palette: GLASS_CARDS.training,
    gif: require("../assets/gifs/Brain.gif"), still: require("../assets/gifs/Brain.png"), loopMs: 1120, loops: 2, training: true,
  },
  {
    title: "Daily Missions", subtitle: "Test your skills under real conditions", glow: CARD_GLOWS.missions, palette: GLASS_CARDS.missions,
    gif: require("../assets/gifs/Rocket.gif"), still: require("../assets/gifs/Rocket.png"), loopMs: 2920, loops: 1, missions: true,
  },
  {
    title: "Full Clearance", subtitle: "Unlimited, customisable training", glow: CARD_GLOWS.clearance, palette: GLASS_CARDS.clearance,
    gif: require("../assets/gifs/Astronaut.gif"), still: require("../assets/gifs/Astronaut.png"), loopMs: 2880, loops: 1, clearance: true,
  },
];

// The island's room on Home (the Space Station is drawn there by App's StationLayer), as a share of the width.
export const ISLAND_SLOT = 1.0;
// How far the island's room reaches up under the cadet score, and the planet's name up into the room (points):
// they are written over the island's sky (the island's view is behind the page).
export const ISLAND_OVERLAP = { score: 56, name: 22 };
const formatPoints = (points) => Math.round(points).toLocaleString("en-US");

// One line: what is done today (one dot per competence), the current streak, the ranking (needs the server:
// a dash until then, except in debug mode).
function TodayStrip({ summary, rankings }) {
  const streak = summary?.streak ?? 0;
  return <View style={styles.strip}>
    <View style={styles.stripCell}>
      <Text style={styles.stripLabel}>TODAY</Text>
      <View style={styles.dots}>{COMPETENCES.map((key) => {
        const done = summary?.todayDone.includes(key);
        return <View key={key} style={[styles.dot, { borderColor: CATEGORY_COLORS[key] }, done ? { backgroundColor: CATEGORY_COLORS[key], shadowColor: CATEGORY_COLORS[key], shadowOpacity: 0.65, shadowRadius: 6 } : styles.dotPending]} />;
      })}</View>
    </View>
    <View style={styles.stripDivider} />
    <View style={styles.stripCell}>
      <Text style={styles.stripLabel}>STREAK</Text>
      <Text style={styles.stripValue}>{streak} {streak === 1 ? "day" : "days"}</Text>
    </View>
    <View style={styles.stripDivider} />
    <View style={styles.stripCell}>
      <Text style={styles.stripLabel}>RANKING</Text>
      <Text style={styles.stripValue}>{rankings ? `Top ${rankings.overall}%` : "—"}</Text>
    </View>
  </View>;
}

// The still (first frame) is always mounted. While the card is the centred one, the animated version is mounted
// on top and plays `loops` times, then again every REPLAY_MS (remounting is what restarts a GIF from its first
// frame). The still is hidden only while the GIF is actually on screen; if it never loads we give up quietly.
// `placement`: { size, left, top } (the glass cards); by default the classic card's top-left corner.
function CardEmoji({ card, active, placement = null }) {
  const [run, setRun] = useState(0);
  const [gifLoaded, setGifLoaded] = useState(false);
  const size = placement?.size ?? card.emojiSize ?? EMOJI_SIZE;
  // Bigger emojis keep their bottom-left corner anchored (not their top-left), so growing `size` extends
  // upward/rightward into the card's empty space instead of drifting down into the title text.
  const imageStyle = placement
    ? { position: "absolute", width: size, height: size, top: placement.top, left: placement.left }
    : { position: "absolute", width: size, height: size, top: EMOJI_BOTTOM - size, left: EMOJI_LEFT };

  useEffect(() => {
    setGifLoaded(false);
    if (!active) { setRun(0); return undefined; }
    let count = 1;
    setRun(count);
    const replay = setInterval(() => { count += 1; setGifLoaded(false); setRun(count); }, REPLAY_MS);
    return () => clearInterval(replay);
  }, [active]);

  useEffect(() => {
    if (!run) return undefined;
    const timer = setTimeout(() => { setRun(0); setGifLoaded(false); }, gifLoaded ? card.loopMs * card.loops : GIF_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [run, gifLoaded, card.loopMs, card.loops]);

  return <View style={styles.trainingEmoji}>
    <Image source={card.still} style={[imageStyle, run > 0 && gifLoaded && styles.emojiHidden]} />
    {run > 0 ? <Image key={run} source={card.gif} onLoad={() => setGifLoaded(true)} style={imageStyle} /> : null}
  </View>;
}

// The glass card (default): a band with the emoji on the left, a thin divider, the title and subtitle, a chevron.
function GlassTrainingCard({ card, onPress, index, scrollX, active }) {
  const position = index * CARD_INTERVAL;
  const frameStyle = useAnimatedStyle(() => {
    const range = [position - CARD_INTERVAL, position, position + CARD_INTERVAL];
    return { transform: [{ scale: interpolate(scrollX.value, range, [0.95, 1, 0.95], Extrapolation.CLAMP) }] };
  });
  return <Animated.View style={[styles.trainingCardFrame, frameStyle]}>
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [pressed && styles.pressed]}>
      <GlassCard width={CARD_WIDTH} height={GLASS_HEIGHT} palette={card.palette} animate={active}>
        <CardEmoji card={card} active={active} placement={{ ...GLASS_EMOJI, top: (GLASS_HEIGHT - GLASS_EMOJI.size) / 2 }} />
        <View style={styles.glassDivider} />
        <View style={styles.glassText}>
          <Text style={styles.glassTitle} numberOfLines={1}>{card.title}</Text>
          <Text style={styles.glassSubtitle} numberOfLines={2}>{card.subtitle}</Text>
        </View>
        <View style={styles.glassChevron}><ChevronIcon color="rgba(255,255,255,0.85)" size={20} /></View>
      </GlassCard>
    </Pressable>
  </Animated.View>;
}

// The classic card (Settings → Developer → Training cards): the tall glowing card with the emoji on top.
function TrainingCard({ card, onPress, index, scrollX, active }) {
  const position = index * CARD_INTERVAL;
  const frameStyle = useAnimatedStyle(() => {
    const range = [position - CARD_INTERVAL, position, position + CARD_INTERVAL];
    return { transform: [{ scale: interpolate(scrollX.value, range, [0.94, 1, 0.94], Extrapolation.CLAMP) }] };
  });
  return <Animated.View style={[styles.trainingCardFrame, frameStyle]}>
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.trainingPressable, pressed && styles.pressed]}>
      <GlowCard width={CARD_WIDTH} glow={card.glow} animate={active} style={styles.trainingCard}>
        <CardEmoji card={card} active={active} />
        <View style={styles.trainingText}>
          <Text style={styles.trainingTitle}>{card.title}</Text>
          <Text style={styles.trainingSubtitle}>{card.subtitle}</Text>
        </View>
      </GlowCard>
    </Pressable>
  </Animated.View>;
}

// `homeScroll` / `scrollRef`: the page's vertical scroll, shared with the island's layer (it follows it);
// `onSlotLayout({ y, height })`: where the island's room is in the page; `onOpenBase`: the island or its planet
// name was tapped.
export function HomeScreen({ onOpenTraining, onOpenClearance, onOpenMissions, onOpenBase, homeScroll, scrollRef, onSlotLayout }) {
  const { width } = useWindowDimensions();
  const planet = useStationValue((s) => s.planet);
  const slotHeight = Math.round(width * ISLAND_SLOT);
  const onPageScroll = useAnimatedScrollHandler({ onScroll: (event) => { if (homeScroll) homeScroll.value = event.contentOffset.y; } });
  const { summary, rankings, debug } = useStats();
  const Card = debug.cardStyle === "classic" ? TrainingCard : GlassTrainingCard;
  const trainingScrollX = useSharedValue(0);
  const [activeCard, setActiveCard] = useState(0);
  const onTrainingScroll = useAnimatedScrollHandler({
    onScroll: (event) => { trainingScrollX.value = event.contentOffset.x; },
  });
  // The centred card changes as soon as the scroll passes the halfway point, not once the scroll has settled.
  useAnimatedReaction(() => Math.max(0, Math.min(trainingCards.length - 1, Math.round(trainingScrollX.value / CARD_INTERVAL))), (index, previous) => { if (index !== previous) runOnJS(setActiveCard)(index); });
  // Warm the image cache so the animated icons start without a loading gap (matters mostly in development,
  // where assets come from the dev server).
  useEffect(() => { trainingCards.forEach((card) => { const uri = Image.resolveAssetSource?.(card.gif)?.uri; if (uri) void Image.prefetch(uri).catch(() => {}); }); }, []);

  return <View style={styles.container}>
    <Animated.ScrollView ref={scrollRef} scrollEnabled={false} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollEventThrottle={16} onScroll={onPageScroll}>
      <View style={styles.scoreTop}>
        <Text style={styles.scoreLabel}>CADET SCORE</Text>
        {debug.enabled && summary ? <DebugBadge todayKey={summary.todayKey} /> : null}
      </View>
      <Text numberOfLines={1} style={styles.score}>{formatPoints(summary?.cadetScore ?? 0)}</Text>

      <View style={{ height: slotHeight, marginTop: -ISLAND_OVERLAP.score }} onLayout={(event) => onSlotLayout?.({ y: event.nativeEvent.layout.y, height: slotHeight })} />
      <Pressable onPress={onOpenBase} hitSlop={10} style={[styles.planetName, { marginTop: -ISLAND_OVERLAP.name }]}>
        <Text style={styles.planetText}>{planet ? getPlanet(planet).name.toUpperCase() : " "}</Text>
      </Pressable>

      <Animated.ScrollView horizontal showsHorizontalScrollIndicator={false} directionalLockEnabled decelerationRate="fast" disableIntervalMomentum snapToInterval={CARD_INTERVAL} snapToAlignment="start" style={styles.trainingScroll} contentContainerStyle={styles.trainingRow} scrollEventThrottle={16} onScroll={onTrainingScroll}>
        {trainingCards.map((card, index) => <Card key={card.title} card={card} index={index} scrollX={trainingScrollX} active={index === activeCard} onPress={card.training ? onOpenTraining : card.clearance ? onOpenClearance : card.missions ? onOpenMissions : undefined} />)}
      </Animated.ScrollView>

      <TodayStrip summary={summary} rankings={rankings} />
    </Animated.ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  // (See-through: the island's view is behind the page, StationLayer.)
  container: { flex: 1 },
  content: { paddingTop: 30, paddingBottom: 160 },
  planetName: { alignSelf: "center", paddingHorizontal: 12, paddingVertical: 2 },
  planetText: { color: "rgba(255,255,255,0.78)", fontFamily: "Gontserrat-Light", fontSize: 13, letterSpacing: 7 },
  scoreTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 24 },
  scoreLabel: { paddingHorizontal: 26, color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 12, letterSpacing: 2.1, marginBottom: 0 },
  // lineHeight is Nunito's natural line box (ascent 1.011em + descent 0.353em) so iOS never clips the digits.
  score: { paddingHorizontal: 24, color: SPACE_CADET.white, fontFamily: "Nunito-ExtraLight", fontSize: 52, lineHeight: 71, letterSpacing: -1 },
  // (Room above and below the cards for the glass cards' glow, which reaches outside them.)
  trainingScroll: { marginTop: 6 },
  trainingRow: { paddingLeft: 20, paddingRight: 20, paddingVertical: 16 },
  trainingCardFrame: { width: CARD_WIDTH, marginRight: CARD_GAP },
  trainingPressable: {},
  trainingCard: {},
  trainingEmoji: { ...StyleSheet.absoluteFill },
  emojiHidden: { opacity: 0 },
  trainingText: { position: "absolute", left: 28, right: 28, bottom: 26 },
  glassDivider: { position: "absolute", left: GLASS_EMOJI.left + GLASS_EMOJI.size + 16, top: GLASS_HEIGHT * 0.26, bottom: GLASS_HEIGHT * 0.26, width: StyleSheet.hairlineWidth, backgroundColor: "rgba(255,255,255,0.22)" },
  glassText: { position: "absolute", left: GLASS_EMOJI.left + GLASS_EMOJI.size + 32, right: 44, top: 0, bottom: 0, justifyContent: "center" },
  glassTitle: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 25 },
  glassSubtitle: { color: "rgba(255,255,255,0.62)", fontFamily: "Nunito-Light", fontSize: 13.5, lineHeight: 18, marginTop: 3 },
  glassChevron: { position: "absolute", right: 16, top: 0, bottom: 0, justifyContent: "center" },
  trainingTitle: { color: SPACE_CADET.white, fontFamily: "Nunito-Light", fontSize: 30 },
  trainingSubtitle: { color: "rgba(255,255,255,0.62)", fontFamily: "Nunito-Light", fontSize: 16, marginTop: 4 },
  strip: { flexDirection: "row", alignItems: "stretch", paddingHorizontal: 24, marginTop: 28 },
  stripCell: { flex: 1 },
  stripDivider: { width: StyleSheet.hairlineWidth, backgroundColor: SPACE_CADET.borderDefault, marginHorizontal: 16 },
  stripLabel: { color: SPACE_CADET.textTertiary, fontFamily: "Gontserrat-Regular", fontSize: 10, letterSpacing: 1.8 },
  stripValue: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Light", fontSize: 19, marginTop: 9 },
  dots: { flexDirection: "row", gap: 6, marginTop: 15, marginBottom: 5 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0 },
  dotPending: { opacity: 0.45 },
  pressed: { transform: [{ scale: 0.97 }] },
});
