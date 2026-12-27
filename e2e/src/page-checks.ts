// ABOUTME: Checks made inside a page: motion that never stops, text cut off, and controls too small to tap.
// ABOUTME: They look at every element, because clipped text makes no scrollbar and no document overflow.
import type { Page } from "playwright";

/** Motion under way now. A colour or opacity change that ends within half a second moves nothing and is left out. */
export function runningAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        const property = (a as CSSTransition).transitionProperty;
        const lasts = Number(a.effect?.getComputedTiming().endTime ?? 0);
        const still = !!property && /color|opacity|fill|stroke/.test(property) && lasts <= 500;
        return { still, text: `${property ? `transition of ${property}` : (a as CSSAnimation).animationName} for ${lasts} ms on ${target?.tagName.toLowerCase()} "${(target?.textContent ?? "").trim().slice(0, 30)}" class "${target?.className.toString().slice(0, 80)}"` };
      })
      .filter((a) => !a.still)
      .map((a) => a.text),
  );
}

export function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
      if (!element.checkVisibility()) continue;
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      // Text for screen readers only is clipped on purpose.
      if (box.width <= 1 || box.height <= 1) continue;
      const label = `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 40)}"`;
      if (style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth) found.push(`${label} ends in an ellipsis`);
      if (box.right > width + 1 && element.children.length === 0) found.push(`${label} reaches ${Math.round(box.right)} px of ${width}`);
    }
    if (document.documentElement.scrollWidth > width) found.push(`the page scrolls sideways (${document.documentElement.scrollWidth} px)`);
    return found;
  });
}

export function smallTargets(page: Page, minimum: number): Promise<string[]> {
  return page.evaluate((least) => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("a[href], button, input, select, [role=button], [role=radio], [role=checkbox], [role=switch], [role=link]")) {
      if (!element.checkVisibility()) continue;
      // A label around or beside an input is part of what can be tapped.
      const label = (element as HTMLInputElement).labels?.[0];
      const boxes = [element, label].filter((e): e is HTMLElement => !!e).map((e) => e.getBoundingClientRect());
      const width = Math.max(...boxes.map((b) => b.width));
      const height = Math.max(...boxes.map((b) => b.height));
      // A skip link is a dot until it has focus; it cannot be tapped then.
      if (width <= 4 || height <= 4) continue;
      if (width < least - 0.1 || height < least - 0.1) found.push(`"${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}" is ${width.toFixed(1)}x${height.toFixed(1)}`);
    }
    return found;
  }, minimum);
}
