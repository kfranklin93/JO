'use client';

import * as React from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import Image from 'next/image';
import { siteConfig } from '@/config/site';
import { MagneticButton } from '@/components/ui/MagneticButton';
import { RealScoutSimpleSearch } from '@/components/widgets/RealScout';

// JOEY UPDATE: Created search-first hero with parallax scrolling inspired by Chase Mizell
// Features cinematic background, prominent search bar, and layered motion effects

/** Tailwind's `sm` breakpoint, as a media query. 40rem is the v4 default. */
const SM_QUERY = '(min-width: 40rem)';

/**
 * Whether the viewport is at or above `sm`.
 *
 * The parallax below is desktop-only now — see the layout note in the
 * component — and the three transforms are written into inline `style`
 * objects, which no media query can reach. So the breakpoint has to be read
 * in JS as well as in the class lists.
 *
 * It starts `false` so the server emits the mobile markup, and the effect
 * settles it before a visitor can scroll, so a desktop hero never shows an
 * untransformed frame. The `matchMedia` guard is for jsdom, which does not
 * implement it at all and which renders this hero in the test suite — both
 * directly and through the homepage.
 */
function useIsWideViewport() {
  const [isWide, setIsWide] = React.useState(false);

  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(SM_QUERY);
    const sync = () => setIsWide(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  return isWide;
}

export function EnhancedHeroSection() {
  const heroRef = React.useRef<HTMLDivElement>(null);

  // JOEY UPDATE: Parallax scroll effects for layered depth
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });

  // JOEY UPDATE: Transform values for parallax layers
  const imageY = useTransform(scrollYProgress, [0, 1], ['0%', '30%']);
  const contentY = useTransform(scrollYProgress, [0, 1], ['0%', '50%']);
  const opacity = useTransform(scrollYProgress, [0, 0.5], [1, 0]);

  /* `useScroll` and all three transforms are called unconditionally and still
     target the section, which renders at every width — only whether their
     output is *applied* changes. The photo is in the layout flow below `sm`,
     so a parallax offset there would slide it over the content above it and a
     scroll-linked fade would blank the headline on the way down to it. */
  const isWide = useIsWideViewport();

  /* Spread, rather than `style={isWide ? {…} : undefined}`: this project
     compiles with `exactOptionalPropertyTypes`, which rejects an explicit
     `undefined` on an optional prop. Spreading an empty object leaves the
     mobile layers with no inline transform at all, which is the point — a
     `translateY(0%)` would still promote them to their own layer. */
  const contentParallax = isWide ? { style: { y: contentY, opacity } } : {};
  const imageParallax = isWide ? { style: { y: imageY } } : {};

  return (
    /* Hunter, like every other dark surface on the site. This used to be navy
       on the argument that the wash is photographic rather than a brand fill,
       but on screen it read as a blue hero on a green site, which is what the
       owner was looking at when he asked for it to change.
       Opacities are unchanged from the navy version and did not need to move:
       hunter (#14291F, relative luminance 0.020) is darker than eXp navy
       (#0F2A5E, 0.026), so the same `/60` multiply plus the same gradient
       suppress the photograph slightly *more* than before. The headline is
       bone at 13:1 against the fill and nothing about the wash got lighter.
       The gold-button note that used to be here described the hero's Search
       button, which is gone: the search is RealScout's widget now and draws
       its own control.

       ## That wash is full-bleed from `sm` up only

       Below `sm` this is two stacked zones instead of one layered one: the
       copy, the search and the two actions on the solid hunter fill, and the
       photograph in a band of its own beneath them, unwashed.

       The reason is arithmetic rather than taste. Measured at 390x844: the
       section ran 987px tall, and the photo layer — `inset-0 h-[120%]`, so
       390x1184 — is a 0.329-aspect box holding a 0.75-aspect portrait, which
       `object-cover` scales by *height*. Rendered 890x1184: 250px cropped off
       each side and nothing at all off the top or bottom. So `object-top` was
       a no-op vertically and there was no pan available. Joey's head sat at
       310-433 with the subhead across his eyes (284-368), the search across
       his chin (416-454) and both buttons on his chest (502-654). The only
       clear gap anywhere near his face was 48px.

       Vertical slack only exists when the photo box is shorter than the
       portrait's natural height at that width, 390/0.75 = 519px — hence the
       fixed-height band below, which has real slack and can therefore be
       framed. Do not reach for `object-position` on the full-bleed layer to
       fix a mobile crop; it cannot do anything there. */
    <section ref={heroRef} className="relative min-h-screen overflow-hidden bg-hunter">
      {/* JOEY UPDATE: Hero content with parallax motion */}
      <motion.div
        {...contentParallax}
        className="relative z-10 flex min-h-screen flex-col items-center justify-center px-8 py-20 text-center"
      >
        <div className="mx-auto w-full max-w-5xl">
          {/* JOEY UPDATE: Welcoming headline for broad audience */}
          <motion.h1
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="font-serif text-5xl leading-tight text-bone sm:text-6xl lg:text-7xl xl:text-8xl"
          >
            Find Your Perfect Home
            <br />
            <span className="text-champagne">in Atlanta</span>
          </motion.h1>

          {/* JOEY UPDATE: Friendly, inviting subheadline */}
          <motion.p
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.4 }}
            className="mx-auto mt-6 max-w-2xl font-sans text-xl text-bone/90 sm:text-2xl"
          >
            Expert guidance for buyers and sellers across Atlanta's most desirable neighborhoods
          </motion.p>

          {/* The real search, from Joey's RealScout account.
              What was here was theatre: an input and a Search button whose
              handler set `window.location.href` to
              `/properties?search=<query>`, a parameter that page never read,
              landing the visitor on four invented homes with no relation to
              what they typed. The state and the handler are gone with it.
              RealScout's simple-search element draws its own input and
              button, so there is no markup to colour here — its custom
              properties are mapped onto the brand tokens in the `@layer base`
              block of globals.css, including the width constraint that keeps
              the owner's 640px off a 390px viewport. */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.6 }}
            className="mx-auto mt-12 w-full max-w-3xl"
          >
            <RealScoutSimpleSearch />
          </motion.div>

          {/* JOEY UPDATE: Quick action buttons */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.8 }}
            className="mt-12 flex flex-wrap items-center justify-center gap-4"
          >
            {/* A solid primary and one outlined alternative.
                This pair used to be two `champagneOutline` buttons, which was
                correct while the hero also drew a solid gold Search: three
                solid gold buttons in one hero is heavy, so the quick actions
                were both stepped down. That Search is gone — the search is
                RealScout's `simple-search` element now, and it draws a bordered
                input, not a filled button. The reason for stepping both of
                these down left with it, and what was left was a hero whose
                every action was secondary weight, with nothing to press.
                Verified at 390px against the photograph: two gold outlines
                over a portrait read as a pair of empty frames.
                `champagne` is the solid fill — onyx label at 8.4:1 on gold,
                gold at 6.5:1 on the hunter wash — and it matches the primary
                on /sell-home, where "Ask About Selling" is solid and "Send
                Your Details" is outlined. Same split, same order of weight.
                `I'm Selling` stays outlined as the alternative; the blur stays
                on it to separate the border from the photograph, and the
                solid fill does not need one. */}
            <MagneticButton href="/buy-home" variant="champagne" size="lg">
              I'm Buying
            </MagneticButton>
            <MagneticButton
              href="/sell-home"
              variant="champagneOutline"
              size="lg"
              className="backdrop-blur-md"
            >
              I'm Selling
            </MagneticButton>
          </motion.div>

          {/* JOEY UPDATE: Agent info and contact */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 1 }}
            className="mt-16 border-t border-bone/30 pt-8"
          >
            <p className="font-sans text-lg text-bone">
              <span className="font-medium text-champagne">{siteConfig.fullName}</span>
              {' • '}
              {siteConfig.subtitle}
            </p>
            {/* The signature line, set in Cormorant Garamond italic — the
                display face loads its own true italic, so there is no separate
                signature token to reach for. Champagne measures 6.5:1 on the
                hunter wash. */}
            <p className="mt-3 font-serif text-3xl italic text-champagne sm:text-4xl">
              {siteConfig.tagline}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-6">
              <a
                href={`tel:${siteConfig.contact.phone}`}
                className="flex items-center gap-2 rounded-full bg-bone/15 px-4 py-2 font-sans text-sm font-medium text-bone backdrop-blur-sm transition-all hover:bg-champagne hover:text-champagne-foreground"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
                </svg>
                {siteConfig.contact.phoneDisplay}
              </a>
              <a
                href={`mailto:${siteConfig.contact.email}`}
                className="flex items-center gap-2 rounded-full bg-bone/15 px-4 py-2 font-sans text-sm font-medium text-bone backdrop-blur-sm transition-all hover:bg-champagne hover:text-champagne-foreground"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
                </svg>
                Email Me
              </a>
            </div>
          </motion.div>
        </div>
      </motion.div>

      {/* JOEY UPDATE: Scroll indicator
          Desktop only. It is anchored to the section's bottom edge, and below
          `sm` that edge is now the bottom of the photo band — so it would
          render a label and an arrow across Joey's chest, which is the exact
          thing this layout exists to stop. It also has nothing left to say
          there: on a phone the hero is a column that visibly continues past
          the fold rather than a single locked screen. */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.8, delay: 1.2 }}
        className="absolute bottom-8 left-1/2 z-10 hidden -translate-x-1/2 sm:block"
      >
        <div className="flex flex-col items-center gap-2">
          <span className="font-sans text-sm uppercase tracking-wider text-bone/60">Scroll to explore</span>
          <motion.svg
            animate={{ y: [0, 8, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
            className="h-6 w-6 text-bone/60"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
          </motion.svg>
        </div>
      </motion.div>

      {/* The photograph. One element, two jobs.

          From `sm` up it is what it always was: the parallax layer, absolutely
          positioned over the whole section at `h-[120%]` so there is travel to
          offset, behind the content because the content carries `z-10`. It is
          last in the DOM rather than first for the sake of the mobile case
          below — paint order between an untiered absolute layer and a `z-10`
          sibling does not depend on source order, so nothing about the desktop
          hero moves.

          Below `sm` it leaves the stacking context entirely and becomes the
          last block in the column: a 380px band at the bottom of the hero,
          under the copy, the search, the actions and the signature block. 380
          is below the 519px threshold in the section note above, so the
          portrait overflows the band vertically by 140px and `object-position`
          finally has something to move. `50% 35%` spends 49px of that slack on
          the photo's generous headroom, which puts the top of Joey's head
          around 87px down the band and his face clear of the fade above it.

          The band is the hero's bottom edge on purpose: the section that
          follows is a light one, so the photograph ends on a section boundary
          and needs no second gradient over his torso to close it off. */}
      <motion.div
        {...imageParallax}
        className="relative h-[380px] w-full sm:absolute sm:inset-0 sm:h-[120%]"
      >
        <Image
          src="/images/joey-hero-instagram.jpg"
          /* Meaningful because it is now a portrait a visitor can actually
             see, rather than a washed-out backdrop. "Atlanta Real Estate"
             described the mood of the old wash and named nobody. */
          alt={`${siteConfig.fullName}, ${siteConfig.subtitle}`}
          fill
          priority
          /* `object-top` is what the full-bleed layer needs — there the box is
             taller than it is wide, the crop is vertical and anchoring to the
             top keeps Joey's head in frame. The band crops the other way, so
             it sets its own position. */
          className="object-cover object-[50%_35%] sm:object-top"
          /* Accurate at both widths: the band is `w-full` inside a section
             with no horizontal padding, so it is 100vw too. */
          sizes="100vw"
          quality={90}
        />
        {/* Base dark wash — kills brightness of the photo uniformly.
            Desktop only, along with the gradient below it: between them they
            take roughly 80% of the photograph's brightness out, which is
            correct behind text and is most of why Joey was invisible on a
            phone. Nothing is laid over him in the band. */}
        <div className="absolute inset-0 hidden bg-hunter/60 mix-blend-multiply sm:block" />
        {/* Gradient overlay — ensures top and bottom text areas are fully
            legible. Desktop only for the same reason: below `sm` no text is
            over the photograph, so there is nothing here to rescue. */}
        <div className="absolute inset-0 hidden bg-gradient-to-b from-hunter/80 via-hunter/50 to-hunter/90 sm:block" />
        {/* The band's only overlay: a 48px fade carrying the hunter fill into
            the top of the photograph so the two zones meet on a soft edge
            instead of a ruled line. It sits above empty backdrop, not above
            Joey — see the framing arithmetic above. */}
        <div className="absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-hunter via-hunter/70 to-transparent sm:hidden" />
      </motion.div>
    </section>
  );
}

