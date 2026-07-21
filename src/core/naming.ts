import type { Operation, ProviderId } from "./types";

const ACTION_NAMES: Record<Operation, string> = {
  lineart: "线稿",
  "flat-color": "基础色",
  render: "渲染"
};

export function createLayerName(operation: Operation, provider: ProviderId, presetName: string, date = new Date()): string {
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
    String(date.getHours()).padStart(2, "0"),
    String(date.getMinutes()).padStart(2, "0")
  ].join("");
  return `AI-${ACTION_NAMES[operation]}-${provider}-${presetName}-${stamp}`;
}
