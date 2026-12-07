import { SafeAreaView, StyleSheet, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { useEffect, useRef, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";

import { AppNavBar } from "./src/components/AppNavBar";
import { ErrorBoundary } from "./src/components/ErrorBoundary";
import { LaunchScreen } from "./src/components/LaunchScreen";
import { ExercisesScreen } from "./src/screens/ExercisesScreen";
import { BaseScreen } from "./src/screens/BaseScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { DailyMissionSheet } from "./src/missions/DailyMissionSheet";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { StatisticsScreen } from "./src/screens/StatisticsScreen";
import { StationLayer, StationTouch } from "./src/station/native/StationLayer";
import { SPACE_CADET } from "./src/theme/spaceCadet";
import { ensureAudioReady } from "./src/utils/audio";

export default function App() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryMode, setLibraryMode] = useState("clearance");
  const [missionOpen, setMissionOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [launchGameKey, setLaunchGameKey] = useState(null);
  // The Space Station: one view laid over the pages (StationLayer), a window on Home's island room, the whole
  // screen on the Base page.
  const [baseOpen, setBaseOpen] = useState(false);
  const [islandSlot, setIslandSlot] = useState(null);
  const [baseSheet, setBaseSheet] = useState(300);
  // The pages' area in the window (below the status bar, above the home indicator): the station's view covers the
  // whole window, Home's island room is placed from it.
  const screenRef = useRef(null);
  const [insets, setInsets] = useState(null);
  const homeScroll = useSharedValue(0);
  // 0 on Home, 1 on the Base page: the pages fade out, the island's view takes the screen (StationLayer).
  const stationExpand = useSharedValue(0);
  const homeScrollRef = useAnimatedRef();
  const { width, height: windowHeight } = useWindowDimensions();
  const pagerRef = useRef(null);
  const pagerPlaced = useRef(false);
  const [pagerHeight, setPagerHeight] = useState(0);
  const pageProgress = useSharedValue(1);
  const onPagerScroll = useAnimatedScrollHandler((event) => { pageProgress.value = event.contentOffset.x / width; });
  // The page nearest to the screen (0 statistics, 1 home, 2 profile), for content that should only animate when seen.
  const [page, setPage] = useState(1);
  useAnimatedReaction(() => Math.round(pageProgress.value), (now, before) => { if (now !== before) runOnJS(setPage)(now); });
  const [fontsLoaded] = useFonts({
    "Gontserrat-Regular": require("./src/assets/fonts/Gontserrat-Regular.ttf"),
    "Gontserrat-Light": require("./src/assets/fonts/Gontserrat-Light.ttf"),
    "Gontserrat-SemiBold": require("./src/assets/fonts/Gontserrat-SemiBold.ttf"),
    "Gontserrat-Bold": require("./src/assets/fonts/Gontserrat-Bold.ttf"),
    "Nunito-Light": require("./src/assets/fonts/Nunito-Light.ttf"),
    "Nunito-ExtraLight": require("./src/assets/fonts/Nunito-ExtraLight.ttf"),
    "NunitoSans-ExtraLight": require("./src/assets/fonts/NunitoSans-ExtraLight.ttf"),
  });

  useEffect(() => { ensureAudioReady(); }, []);

  function measureScreen() {
    screenRef.current?.measureInWindow((x, y, w, h) => setInsets({ top: Math.max(0, y), bottom: Math.max(0, windowHeight - y - h) }));
  }
  function placePager(event) {
    setPagerHeight(event.nativeEvent.layout.height);
    if (pagerPlaced.current) return;
    pagerPlaced.current = true;
    pagerRef.current?.scrollTo({ x: width, animated: false });
  }
  function selectPage(index) { pagerRef.current?.scrollTo({ x: Math.max(0, Math.min(2, index)) * width, animated: true }); }
  // A quick flick that starts on the island goes on to the pages (or scrolls Home).
  function flickScroll(dy) { homeScrollRef.current?.scrollTo({ y: Math.max(0, homeScroll.value + dy), animated: true }); }

  function openClearance() { setLaunchGameKey(null); setLibraryMode("clearance"); setLibraryOpen(true); }
  function openTraining() { setLaunchGameKey(null); setLibraryMode("daily"); setLibraryOpen(true); }
  function closeLibrary() { setLaunchGameKey(null); setLibraryOpen(false); }

  if (!fontsLoaded) return <GestureHandlerRootView style={styles.app}><StatusBar style="light" /></GestureHandlerRootView>;
  return (
    <GestureHandlerRootView style={styles.app}>
      <StatusBar style="light" />
      {pagerHeight && islandSlot && insets ? <ErrorBoundary name="The Space Station"><StationLayer frame={{ width, height: windowHeight }} mode={baseOpen ? "base" : "home"} expand={stationExpand} pageProgress={pageProgress}
        slot={{ y: insets.top + islandSlot.y, height: islandSlot.height }} visible={{ top: insets.top + 64, bottom: windowHeight - baseSheet }}
        active={!libraryOpen && !missionOpen && !settingsOpen && (baseOpen || page === 1)} /></ErrorBoundary> : null}
      <SafeAreaView pointerEvents={baseOpen ? "none" : "box-none"} style={[styles.topSafeArea, baseOpen && styles.pagesHidden]}>
        <View ref={screenRef} style={styles.screen} onLayout={measureScreen}>
          <Animated.ScrollView ref={pagerRef} horizontal pagingEnabled bounces={false} showsHorizontalScrollIndicator={false} scrollEventThrottle={16} contentOffset={{ x: width, y: 0 }} onLayout={placePager} onScroll={onPagerScroll}>
            <View style={{ width, height: pagerHeight }}><StatisticsScreen active={page === 0 && !libraryOpen && !missionOpen && !settingsOpen} /></View>
            <View style={{ width, height: pagerHeight }}><HomeScreen onOpenTraining={openTraining} onOpenClearance={openClearance} onOpenMissions={() => setMissionOpen(true)} onOpenBase={() => setBaseOpen(true)} homeScroll={homeScroll} scrollRef={homeScrollRef} onSlotLayout={setIslandSlot} /></View>
            <View style={{ width, height: pagerHeight }}><ProfileScreen onOpenSettings={() => setSettingsOpen(true)} /></View>
          </Animated.ScrollView>
          {libraryOpen ? <ExercisesScreen key={libraryMode} mode={libraryMode} initialGameKey={launchGameKey} onClose={closeLibrary} /> : null}
          {missionOpen ? <DailyMissionSheet onClose={() => setMissionOpen(false)} /> : null}
          {settingsOpen ? <SettingsScreen onClose={() => setSettingsOpen(false)} /> : null}
        </View>
      </SafeAreaView>
      {pagerHeight && islandSlot && insets ? <StationTouch frame={{ width, height: windowHeight }} mode={baseOpen ? "base" : "home"} expand={stationExpand} pageProgress={pageProgress}
        slot={{ y: insets.top + islandSlot.y, height: islandSlot.height }} hidden={libraryOpen || missionOpen || settingsOpen}
        onTap={() => setBaseOpen(true)} onFlickPage={(direction) => selectPage(page + direction)} onFlickScroll={flickScroll} /> : null}
      {baseOpen ? <ErrorBoundary name="The Base page"><BaseScreen insets={insets ?? { top: 0, bottom: 0 }} onClose={() => setBaseOpen(false)} onSheetChange={setBaseSheet} /></ErrorBoundary> : null}
      {!libraryOpen && !missionOpen && !settingsOpen && !baseOpen ? <AppNavBar progress={pageProgress} onSelect={selectPage} /> : null}
      <LaunchScreen />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: SPACE_CADET.black },   // The pages, see-through (the island's view is behind them; Statistics and Profile have their own black), above
  // the island's view (zIndex: the order is said, not left to the platform); hidden on the Base page.
  topSafeArea: { flex: 1, zIndex: 1 }, screen: { flex: 1 }, pagesHidden: { opacity: 0 },
});
