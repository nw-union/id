import type { ClockPort, RandomPort } from "../shared/port.ts";
import type { EventUsecase } from "./api.ts";
import type { EventSenderPort, OutboxRepositoryPort } from "./port.ts";
import { newOutboxWorkflow } from "./workflow/outbox.ts";

/**
 * イベント集約のユースケース. workflow/ のワークフローに依存を渡してまとめる
 */
export const newEventUsecase = (
  outbox: OutboxRepositoryPort,
  sender: EventSenderPort,
  clock: ClockPort,
  random: RandomPort,
): EventUsecase => ({
  ...newOutboxWorkflow(outbox, sender, clock, random),
});
