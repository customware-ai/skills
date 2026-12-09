import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Holds an element at the tallest height it reaches while `active`, so a card the dots replace never
 * shrinks the reply mid-turn and the chat above doesn't jump. When `active` ends, it eases back.
 * Resize callbacks run before paint, so a shrink is never drawn; a hidden panel (height 0) never lowers it.
 * Only the release animates (the element's own `transition-[min-height]` class); the hold applies at once,
 * starting from the current height, so a reply held again mid-release doesn't drop.
 */
export function useHeldHeight(active: boolean): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const releasing = useRef<HTMLDivElement>(null);
  useLayoutEffect((): (() => void) | undefined => {
    const element = ref.current;
    if (!element) return;
    if (!active) {
      element.style.transition = "";
      element.style.minHeight = "0px";
      releasing.current = element;
      return;
    }
    // A new turn finishes the last reply's release at once, so nothing above the new turn moves.
    if (releasing.current !== element) releasing.current?.style.setProperty("transition", "none");
    let held = element.offsetHeight;
    element.style.transition = "none";
    element.style.minHeight = `${held}px`;
    const observer = new ResizeObserver(() => {
      held = Math.max(held, element.offsetHeight);
      element.style.minHeight = `${held}px`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);
  return ref;
}
