// @vitest-environment jsdom
/**
 * Structural guards for the hero, written for the mobile rebuild.
 *
 * The bug these exist to prevent recurring: at 390px the photograph was a
 * full-bleed layer behind the copy, and because `object-cover` on a
 * 390x1184 box scales a 3:4 portrait by height there was no vertical crop to
 * pan — so the subhead sat on Joey's eyes, the search on his chin and both
 * buttons on his chest, with no `object-position` value able to move any of
 * it. The fix is a separate photo band below the content, short enough to
 * have vertical slack.
 *
 * So these assert the facts that make the layout correct rather than its
 * markup: that the band exists, that it is short enough for a crop to be
 * possible at all, that it is the last thing in the section so nothing is
 * laid over it, and that the washes which hid him are confined to `sm` and up.
 * Nothing here snapshots a tree — the copy and the animation timings are free
 * to change.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { siteConfig } from '@/config/site';
import { EnhancedHeroSection } from './EnhancedHeroSection';

/**
 * `useScroll` wants an observer jsdom does not have. The hero's entrance
 * animations are `animate`, not `whileInView`, so the stub never has to report
 * an intersection — it only has to exist.
 */
class NoopIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver);
});

const SOURCE = readFileSync(
  join(
    process.cwd(),
    'src',
    'components',
    'sections',
    'EnhancedHeroSection.tsx',
  ),
  'utf-8',
);

/** The width the layout was measured at, and the viewport the owner reported. */
const MOBILE_WIDTH = 390;
/** 1080x1440, so 3:4. */
const PHOTO_ASPECT = 1080 / 1440;

function heroImage(container: HTMLElement) {
  const img = container.querySelector('img');
  if (!img) throw new Error('the hero rendered no image');
  return img;
}

describe('the mobile photo band', () => {
  it('is a fixed-height band short enough to leave a vertical crop', () => {
    const { container } = render(<EnhancedHeroSection />);
    const band = heroImage(container).parentElement;

    // Positioned on mobile, so `fill` has a containing block, and back to the
    // full-bleed parallax layer from `sm` up.
    expect(band?.className).toContain('relative');
    expect(band?.className).toContain('sm:absolute');
    expect(band?.className).toContain('sm:inset-0');

    const height = Number(/h-\[(\d+)px\]/.exec(band?.className ?? '')?.[1]);
    expect(height).toBeGreaterThan(0);
    // The whole point: below this the portrait overflows the band and
    // `object-position` has slack to spend. At or above it, it does not.
    expect(height).toBeLessThan(MOBILE_WIDTH / PHOTO_ASPECT);
  });

  it('frames the band itself and leaves the full-bleed layer anchored to the top', () => {
    const { container } = render(<EnhancedHeroSection />);
    const img = heroImage(container);

    expect(img.className).toContain('object-cover');
    expect(img.className).toMatch(/object-\[50%_\d+%\]/);
    expect(img.className).toContain('sm:object-top');
  });

  it('is the last thing in the section, so no copy or control is over it', () => {
    const { container } = render(<EnhancedHeroSection />);
    const section = container.querySelector('section');
    const band = heroImage(container).parentElement;

    expect(section?.lastElementChild).toBe(band);
  });

  it('keeps the darkening washes above the breakpoint', () => {
    const { container } = render(<EnhancedHeroSection />);
    const band = heroImage(container).parentElement;

    // Everything stretched over the whole photograph is a wash, and a wash is
    // what made Joey invisible on a phone.
    const washes = Array.from(band?.children ?? []).filter((child) =>
      /(^|\s)inset-0(\s|$)/.test(child.className),
    );
    expect(washes).toHaveLength(2);
    for (const wash of washes) {
      expect(wash.className).toContain('hidden');
      expect(wash.className).toContain('sm:block');
    }
  });

  it('covers only the band\u2019s top edge on mobile, to hide the seam', () => {
    const { container } = render(<EnhancedHeroSection />);
    const band = heroImage(container).parentElement;

    const mobileOverlays = Array.from(band?.children ?? []).filter(
      (child) =>
        child.tagName === 'DIV' && !/(^|\s)hidden(\s|$)/.test(child.className),
    );
    expect(mobileOverlays).toHaveLength(1);

    const [fade] = mobileOverlays;
    expect(fade?.className).toContain('top-0');
    expect(fade?.className).toContain('bg-gradient-to-b');
    expect(fade?.className).toContain('sm:hidden');
    // Short enough to stay on the backdrop above his head.
    expect(fade?.className).not.toMatch(/(^|\s)inset-0(\s|$)/);
    expect(fade?.className).toMatch(/(^|\s)h-\d+(\s|$)/);
  });

  it('carries a meaningful alt and is still eagerly loaded for LCP', () => {
    const { container } = render(<EnhancedHeroSection />);
    const img = heroImage(container);

    expect(img.getAttribute('alt')).toContain(siteConfig.fullName);
    expect(img.getAttribute('loading')).not.toBe('lazy');
    expect(img.getAttribute('sizes')).toBe('100vw');
  });
});

describe('the content zone survived the split', () => {
  it('renders the RealScout search exactly once', () => {
    const { container } = render(<EnhancedHeroSection />);
    expect(container.querySelectorAll('realscout-simple-search')).toHaveLength(
      1,
    );
  });

  it('keeps one solid primary action and one outlined alternative', () => {
    const { container } = render(<EnhancedHeroSection />);
    const buying = container.querySelector('a[href="/buy-home"]');
    const selling = container.querySelector('a[href="/sell-home"]');

    expect(buying?.textContent).toContain("I'm Buying");
    expect(selling?.textContent).toContain("I'm Selling");

    // `champagne` is the solid fill; `champagneOutline` draws a border and no
    // fill until hover. Asserted because the hierarchy between them has been
    // reverted once already.
    expect(buying?.className).toMatch(/(^|\s)bg-champagne(\s|$)/);
    expect(selling?.className).not.toMatch(/(^|\s)bg-champagne(\s|$)/);
    expect(selling?.className).toContain('border-champagne');
  });

  it('keeps the byline, the signature line and both contact chips', () => {
    const { container } = render(<EnhancedHeroSection />);

    expect(container.textContent).toContain(siteConfig.fullName);
    expect(container.textContent).toContain(siteConfig.tagline);
    expect(
      container.querySelector(`a[href="tel:${siteConfig.contact.phone}"]`),
    ).not.toBeNull();
    expect(
      container.querySelector(`a[href="mailto:${siteConfig.contact.email}"]`),
    ).not.toBeNull();
  });
});

describe('the hero declares no colour of its own', () => {
  it('has no hex literal and no black/white escape in any class list', () => {
    const classLists = Array.from(SOURCE.matchAll(/className="([^"]*)"/g)).map(
      ([, list]) => list,
    );

    // Guards against the scan passing because the regex matched nothing.
    expect(classLists.length).toBeGreaterThan(10);
    for (const list of classLists) {
      expect(list).not.toMatch(/#[0-9a-fA-F]{3,8}/);
      expect(list).not.toMatch(/-\[(black|white)\]/);
    }
  });
});
