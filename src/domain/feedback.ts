/** The feedback form of the settings. `src-tauri/src/feedback.rs` creates the issue, and must agree on the title and the
    body: what is here is for the link that opens GitHub when it cannot. */

export const CATEGORIES = ["Bug", "Feature", "Feedback"] as const;
export type Category = (typeof CATEGORIES)[number];

/** As the `maxLength` of a field counts them. Rust counts an emoji as one, so it never refuses what fits here. */
export const MAX_MESSAGE = 4000;
/** Without the category. */
const MAX_TITLE = 72;
/** Windows opens nothing longer than about 2080 characters. */
const MAX_LINK = 2000;
const NEW_ISSUE = "https://github.com/ClementGeyer/agentdock/issues/new";

export interface Feedback {
  category: Category;
  /** From `readyMessage`. */
  message: string;
  version: string;
  os: string;
}

/** The message as it is sent, or `null` when there is nothing to send or too much. */
export function readyMessage(typed: string): string | null {
  // Half an emoji, which a paste can leave behind, cannot be sent nor be in a link.
  const message = typed.trim().replace(/\p{Cs}/gu, "\uFFFD");
  return message && message.length <= MAX_MESSAGE ? message : null;
}

const clean = (line: string) =>
  line
    .replace(/\p{White_Space}/gu, " ")
    .replace(/\p{Cc}/gu, "")
    .split(" ")
    .filter(Boolean)
    .join(" ");

/** The first line with something to read, on one line and not too long. */
function summary(message: string) {
  const line = message
    .split(/[\n\r]/)
    .map(clean)
    .find(Boolean);
  // Whole characters: `slice` on the string would cut an emoji in two.
  const letters = [...(line ?? "")];
  if (letters.length <= MAX_TITLE) return line;
  const start = letters.slice(0, MAX_TITLE - 1).join("");
  return `${start.trimEnd()}…`;
}

/** The title and the body of the issue, like in Rust. */
export const feedbackIssue = ({ category, message, version, os }: Feedback) => ({
  title: `[${category}] ${summary(message) ?? category}`,
  body: `${message}\n\nAgentDock v${version} · ${os}`,
});

/** The page of GitHub that creates the same issue, already filled in. `cut` says that the message is too long for a
    link, which then only has its start. */
export function feedbackLink(feedback: Feedback): { url: string; cut: boolean } {
  const { title } = feedbackIssue(feedback);
  const link = (message: string) => {
    const { body } = feedbackIssue({ ...feedback, message });
    return `${NEW_ISSUE}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  };
  const whole = link(feedback.message);
  if (whole.length <= MAX_LINK) return { url: whole, cut: false };

  let room = MAX_LINK - link("…").length;
  let start = "";
  for (const letter of feedback.message) {
    room -= encodeURIComponent(letter).length;
    if (room < 0) break;
    start += letter;
  }
  return { url: link(`${start.trimEnd()}…`), cut: true };
}

/** The system the page runs on, named like `std::env::consts::OS` in Rust. */
export function systemName(userAgent: string): string {
  if (/windows/i.test(userAgent)) return "windows";
  if (/mac os/i.test(userAgent)) return "macos";
  return /linux/i.test(userAgent) ? "linux" : "unknown";
}
