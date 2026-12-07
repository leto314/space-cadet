import { Component } from "react";
import { StyleSheet, Text, View } from "react-native";

import { SPACE_CADET } from "../theme/spaceCadet";

// Keeps a failing part of the screen (the Space Station, for one) from taking the whole app down: it shows a short
// line instead (or nothing, with `silent`) and logs the error.
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error(`${this.props.name ?? "A part of the screen"} failed`, error, info?.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.silent) return null;
    return <View pointerEvents="none" style={styles.box}><Text style={styles.text}>{this.props.name ?? "This part"} could not be shown: {String(this.state.error?.message ?? this.state.error)}</Text></View>;
  }
}

const styles = StyleSheet.create({
  box: { position: "absolute", left: 20, right: 20, top: 120, padding: 14, borderRadius: 16, backgroundColor: "rgba(40,10,14,0.9)" },
  text: { color: SPACE_CADET.white, fontFamily: "Gontserrat-Regular", fontSize: 12, lineHeight: 17 },
});
