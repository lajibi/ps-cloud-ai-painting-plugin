import type { Operation, ProviderId } from "../core/types";

const TASK_KEY = "ps-cloud-ai:last-task";

export type TaskStatus =
  | "capturing"
  | "generating"
  | "importing"
  | "done"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface PersistedTaskStatus {
  id: string;
  status: TaskStatus;
  provider: ProviderId;
  operation: Operation;
  presetName: string;
  outputLabel: string;
  startedAt: number;
  updatedAt: number;
  message: string;
}

const ACTIVE_STATUSES: TaskStatus[] = ["capturing", "generating", "importing"];

export function saveTaskStatus(status: PersistedTaskStatus): void {
  localStorage.setItem(TASK_KEY, JSON.stringify(status));
}

export function loadTaskStatus(): PersistedTaskStatus | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(TASK_KEY) ?? "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function recoverInterruptedTask(now = Date.now()): PersistedTaskStatus | null {
  const previous = loadTaskStatus();
  if (!previous || !ACTIVE_STATUSES.includes(previous.status)) return null;
  const interrupted: PersistedTaskStatus = {
    ...previous,
    status: "interrupted",
    updatedAt: now,
    message: "Photoshop 或插件在任务完成前关闭，生成已中断。"
  };
  saveTaskStatus(interrupted);
  return interrupted;
}
