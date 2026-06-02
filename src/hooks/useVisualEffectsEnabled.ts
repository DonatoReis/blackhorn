import { useEffect, useState } from "react";
import { useDocumentVisible } from "./useDocumentVisible";

function readEffectsEnabled() {
  if (typeof document === "undefined") return true;
  const { reduceEffects, reduceMotion } = document.documentElement.dataset;
  return reduceEffects !== "true" && reduceMotion !== "true";
}

export function useVisualEffectsEnabled() {
  const documentVisible = useDocumentVisible();
  const [effectsEnabled, setEffectsEnabled] = useState(readEffectsEnabled);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const update = () => setEffectsEnabled(readEffectsEnabled());
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-reduce-effects", "data-reduce-motion"],
    });
    return () => observer.disconnect();
  }, []);

  return documentVisible && effectsEnabled;
}
