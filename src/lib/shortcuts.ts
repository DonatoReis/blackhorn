export function normalizeShortcut(value: string) {
  return value
    .split("+")
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const lower = part.toLowerCase();
      if (lower === "cmd" || lower === "command" || lower === "meta") return "Meta";
      if (lower === "ctrl" || lower === "control") return "Control";
      if (lower === "option" || lower === "alt") return "Alt";
      if (lower === "shift") return "Shift";
      return part.length === 1 ? part.toUpperCase() : part;
    })
    .join("+");
}

export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
  const parts = normalizeShortcut(shortcut).split("+").filter(Boolean);
  if (parts.length === 0) return false;

  const key = parts[parts.length - 1];
  if (!key) return false;
  const wantsMeta = parts.includes("Meta");
  const wantsControl = parts.includes("Control");
  const wantsAlt = parts.includes("Alt");
  const wantsShift = parts.includes("Shift");

  return event.metaKey === wantsMeta
    && event.ctrlKey === wantsControl
    && event.altKey === wantsAlt
    && event.shiftKey === wantsShift
    && event.key.toLowerCase() === key.toLowerCase();
}
