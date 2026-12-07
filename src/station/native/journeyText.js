// The words of the Base page's menus, from the game's status (engine/progression.js baseStatus): what a building
// gives, what it still needs, what opens a level, what each card says. The same rules as the web version's journey
// box (ui/journeyPanel.js), without the page around them. Pure JavaScript.

import { getBuildingType, keyName, roleName } from "../engine/index.js";

export const RESOURCE_LABELS = { power: "Power", storage: "Storage", water: "Water", food: "Food", materials: "Materials", research: "Research" };
export const RESOURCE_COLORS = { power: "#FFD45C", storage: "#B9C3D6", water: "#5CC8FF", food: "#8BE36B", materials: "#E39A5C", research: "#C08BFF" };
export const DECORATION_NAMES = { rock: "rocks", shard: "ice spikes", mushroom: "mushrooms", tree: "trees", palm: "palm trees and bushes", moonrock: "craters and rocks", frostpine: "pines and rocks", geode: "crystals and geodes", basalt: "basalt and obsidian" };

// What an offer gives ("+2 power · 2×1", an upgrade: "upgrade · 3 storage").
export function gives(offer) {
  const type = getBuildingType(offer.type);
  const list = Object.entries(offer.gives).filter(([, v]) => v > 0).map(([k, v]) => `${offer.upgrade ? "" : "+"}${v} ${k}`);
  if (!list.length && type.icon) list.push(type.icon);
  const [w, d] = type.footprint ?? [1, 1];
  if (offer.upgrade) list.unshift("upgrade");
  else if (type.kind === "roof") list.push("roof");
  else if (w * d > 1) list.push(`${w}×${d}`);
  return list.join(" · ");
}

// "Habitat, 2 power" (what an offer still lacks; levels are said by the level).
export function needs(missing) {
  return missing
    .filter((m) => m.kind !== "level")
    .map((m) => (m.kind === "building" || m.kind === "module" ? keyName(m.type) : m.kind === "crew" ? `${m.need} crew awake` : `${m.need} ${m.kind}`))
    .join(", ");
}

// What opens a locked level: "2 builds in level 2 (1/2), Habitat".
export function unlockText(level, index) {
  return level.missing.map((m) => {
    if (m.kind === "builds") return `${m.need} builds in level ${m.level + 1} (${m.have}/${m.need})`;
    if (m.kind === "building") return keyName(m.type);
    return `${m.need} ${m.kind} (${m.have})`;
  }).join(", ") || `level ${index} first`;
}

export const levelState = (level) => (!level.open ? "locked" : level.offers.every((o) => o.state === "done" || o.state === "full") ? "complete" : "open");

// The line under a card: "Build 1/3", "Built", "Needs Habitat, 2 power"...
export function offerLine(offer, level) {
  const many = offer.max > 1 ? ` ${offer.built}/${offer.max}` : "";
  const wants = needs(offer.missing);
  if (offer.state === "available") return `${offer.upgrade ? "Upgrade" : "Build"}${many}`;
  if (offer.state === "done") return `${offer.upgrade ? "Upgraded" : "Built"}${many}`;
  if (offer.state === "full") return "Every roof is taken";
  if (offer.state === "moving") return "Place the moved buildings first";
  if (!level.open) return wants ? `Later · needs ${wants}` : "Later";
  return wants ? `Needs ${wants}` : "No room left";
}

// The launch's checklist items still to do: "Landing Pad", "Power 1/2", "Crew awake 2/4".
export const checklistLine = (item) => (item.kind === "building"
  ? keyName(item.type)
  : `${item.kind === "crew" ? "Crew awake" : RESOURCE_LABELS[item.kind]} ${Math.min(item.have, item.need)}/${item.need}`);

export const wakeLabel = (asleep) => (asleep.length ? `Wake up a${/^[aeiou]/.test(roleName(asleep[0].role)) ? "n" : ""} ${roleName(asleep[0].role)}` : "Everyone is awake");
