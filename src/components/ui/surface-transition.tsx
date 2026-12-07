import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Read the media query ourselves so the JS transition is deterministic in
 * tests and does not depend on Motion's module-load snapshot. CSS alone
 * cannot suppress Motion's inline transforms.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(QUERY).matches;
  });
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia(QUERY);
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/**
 * One bounded context transition for the shell heading.
 * `MotionConfig reducedMotion="user"` is supplied by App.
 */
export function SurfaceTransition({
  locationKey,
  children,
}: {
  locationKey: string;
  children: React.ReactNode;
}) {
  const motionReduced = useReducedMotion();
  const reduced = usePrefersReducedMotion() || !!motionReduced;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={locationKey}
        data-testid="surface-transition"
        data-reduced={reduced ? "true" : "false"}
        initial={reduced ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
        transition={
          reduced ? { duration: 0 } : { duration: 0.18, ease: "easeOut" }
        }
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
