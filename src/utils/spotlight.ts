import type { MouseEvent } from "react";

/**
 * Updates CSS custom properties (--mouse-x, --mouse-y) directly on the hovered
 * element so the 1px radial border spotlight follows the pointer with zero React re-renders.
 */
export function handleSpotlightMouseMove(event: MouseEvent<HTMLElement>): void {
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--mouse-x", `${event.clientX - rect.left}px`);
    target.style.setProperty("--mouse-y", `${event.clientY - rect.top}px`);
}
