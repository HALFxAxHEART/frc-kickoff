import { FLIGHT_GOALS, type FlightGoal, type FlightGoalPreset } from "@frckickoff/shared";

export const OWN_TOP = "own-top";
export const OWN_WALL = "own-wall";

export const goalPreset = (id: string): FlightGoalPreset | undefined => FLIGHT_GOALS.find((g) => g.id === id);

export function goalFor(id: string, widthIn: number, openingIn: number, centreIn: number): FlightGoal {
  const w = Math.min(200, Math.max(4, widthIn));
  const c = Math.min(300, Math.max(5, centreIn));
  if (id === OWN_TOP) return { shape: "top", widthIn: w, heightIn: w, centreIn: c, inner: null };
  if (id === OWN_WALL) return { shape: "rect", widthIn: w, heightIn: Math.min(200, Math.max(4, openingIn)), centreIn: c, inner: null };
  return (goalPreset(id) ?? goalPreset("2026")!).goal;
}
