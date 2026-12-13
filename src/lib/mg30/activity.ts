/**
 * Activity feed vocabulary.
 *
 * The UI used to carry connection state, transient messages and their tone in
 * one emoji-prefixed status string. These types split that apart: `mg30Store`
 * owns `connection` + `activity`, and the shell maps `kind` straight onto the
 * tone of the activity strip.
 */

export type ActivityKind = "info" | "success" | "warning" | "error";

/** A message with the tone the UI should render it with. */
export interface ActivityMessage {
  kind: ActivityKind;
  text: string;
}

/** A message plus the moment it was raised, used for auto-expiry. */
export interface Activity extends ActivityMessage {
  at: number;
  /** Optional action offered next to the message, e.g. "USE ORIGINAL". */
  actionLabel?: string;
  action?: () => void;
}

/** Info and success messages are transient feedback; problems stay visible. */
export function isAutoDismissible(kind: ActivityKind): boolean {
  return kind === "info" || kind === "success";
}

export const ACTIVITY_AUTO_DISMISS_MS = 9000;

/**
 * How long a message should stay on screen, or null to keep it until the next
 * message replaces it or the user dismisses it.
 */
export function activityDismissDelay(kind: ActivityKind, isBusy: boolean): number | null {
  if (isBusy || !isAutoDismissible(kind)) return null;
  return ACTIVITY_AUTO_DISMISS_MS;
}
