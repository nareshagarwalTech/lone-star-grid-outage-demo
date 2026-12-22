/** On a narrow screen a list and its details are stacked, so a tap on the list can change something out of view.
 *  Scrolls to the details in that case. Does nothing when they sit side by side. */
export function revealIfStacked(details: HTMLElement | null) {
  requestAnimationFrame(() => {
    const list = details?.previousElementSibling;
    if (!details || !list) return;
    const top = details.getBoundingClientRect().top;
    if (list.getBoundingClientRect().bottom > top + 1) return;
    if (top > window.innerHeight * 0.6) details.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

/** Moves a sideways-scrolling diagram so that the part being explained is in view. The page itself does not move. */
export function centerInScroller(scroller: HTMLElement | null, target: Element | null | undefined) {
  if (!scroller || !target || scroller.scrollWidth <= scroller.clientWidth) return;
  const s = scroller.getBoundingClientRect(), t = target.getBoundingClientRect();
  scroller.scrollBy({ left: t.left + t.width / 2 - (s.left + s.width / 2), behavior: "smooth" });
}
