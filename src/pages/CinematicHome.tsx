import { useEffect, useMemo, useRef } from "react";
import { siteConfig } from "../site.config";
import { EnquirySection } from "../components/EnquirySection";
import type { CinematicSiteConfig, SiteProductItem } from "../types/site-config";

// The single-page, three-section cinematic experience described in
// docs/DEVIN_3D_WEBSITE_SPEC.md: a scroll-scrubbed photo-sequence hero, a
// scroll-driven horizontal products/services rail, and a normal-flow
// enquiry section — all driven by siteConfig alone, with no animation/3D
// libraries and no interception of wheel/touch input. Only rendered by
// App.tsx when siteConfig.variant === "cinematic".
export function CinematicHome({ config }: { config: CinematicSiteConfig }) {
  useEffect(() => {
    document.title = `${siteConfig.businessName} — ${siteConfig.purpose}`;
  }, []);

  const reducedMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  return (
    <div id="top">
      <CinematicHero config={config} reducedMotion={!!reducedMotion} />
      <ProductsRail config={config} reducedMotion={!!reducedMotion} />
      <EnquirySection />
    </div>
  );
}

/** Progress window, in normalized hero progress, each chapter crossfades over. */
const CHAPTER_FADE = 0.05;

function chapterOpacity(progress: number, from: number, to: number): number {
  if (progress <= from - CHAPTER_FADE || progress >= to + CHAPTER_FADE) return 0;
  if (progress < from) return (progress - (from - CHAPTER_FADE)) / CHAPTER_FADE;
  if (progress > to) return ((to + CHAPTER_FADE) - progress) / CHAPTER_FADE;
  return 1;
}

function trackProgress(track: HTMLElement): number {
  const rect = track.getBoundingClientRect();
  const scrollable = rect.height - window.innerHeight;
  if (scrollable <= 0) return 0;
  return Math.min(1, Math.max(0, -rect.top / scrollable));
}

function CinematicHero({ config, reducedMotion }: { config: CinematicSiteConfig; reducedMotion: boolean }) {
  const { hero } = config;
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chapterRefs = useRef<Array<HTMLDivElement | null>>([]);
  const framesRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const loadingRef = useRef<Set<number>>(new Set());
  const queueRef = useRef<number[]>([]);
  const missingRef = useRef<Set<number>>(new Set());
  const currentFrameRef = useRef<number>(hero.firstFrame);
  // Some sequences ship fewer files than `frameCount` claims; frames that
  // 404 shrink the usable range instead of leaving the canvas blank.
  const lastAvailableRef = useRef<number>(hero.firstFrame + hero.frameCount - 1);

  useEffect(() => {
    const lastConfiguredFrame = hero.firstFrame + hero.frameCount - 1;

    const frameUrl = (frame: number) =>
      `${hero.directory}/${hero.filePrefix}${String(frame).padStart(hero.framePadding, "0")}.${hero.fileExtension}`;

    const drawFrame = (frame: number) => {
      const canvas = canvasRef.current;
      const image = framesRef.current.get(frame);
      if (!canvas || !image || !image.complete || !image.naturalWidth) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, hero.maxDevicePixelRatio);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Cover-style fit around the configured focal point.
      const narrow = width < hero.narrowViewportBreakpoint;
      const focal = narrow ? hero.focalPoint.narrow : hero.focalPoint.wide;
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const drawWidth = image.naturalWidth * scale;
      const drawHeight = image.naturalHeight * scale;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(image, (width - drawWidth) * focal.x, (height - drawHeight) * focal.y, drawWidth, drawHeight);
    };

    const evictFarFrames = () => {
      while (framesRef.current.size > hero.maxCachedFrames) {
        const target = currentFrameRef.current;
        let farthest = -1;
        let farthestDistance = -1;
        for (const key of framesRef.current.keys()) {
          const distance = Math.abs(key - target);
          if (distance > farthestDistance) { farthestDistance = distance; farthest = key; }
        }
        if (farthest < 0) return;
        framesRef.current.delete(farthest);
      }
    };

    let disposed = false;

    const pump = () => {
      while (!disposed && loadingRef.current.size < hero.loadConcurrency && queueRef.current.length > 0) {
        const frame = queueRef.current.shift()!;
        if (framesRef.current.has(frame) || loadingRef.current.has(frame) || missingRef.current.has(frame)) continue;
        loadingRef.current.add(frame);
        const image = new Image();
        image.decoding = "async";
        image.onload = () => {
          loadingRef.current.delete(frame);
          if (disposed) return;
          framesRef.current.set(frame, image);
          evictFarFrames();
          if (currentFrameRef.current === frame || framesRef.current.size === 1) drawFrame(frame);
          pump();
        };
        image.onerror = () => {
          loadingRef.current.delete(frame);
          missingRef.current.add(frame);
          if (frame - 1 >= hero.firstFrame && frame - 1 < lastAvailableRef.current) {
            lastAvailableRef.current = frame - 1;
          }
          if (!disposed) pump();
        };
        image.src = frameUrl(frame);
      }
    };

    const request = (frame: number, priority = false) => {
      if (frame < hero.firstFrame || frame > lastConfiguredFrame) return;
      if (framesRef.current.has(frame) || loadingRef.current.has(frame) || missingRef.current.has(frame)) return;
      if (queueRef.current.includes(frame)) return;
      if (priority) queueRef.current.unshift(frame); else queueRef.current.push(frame);
      pump();
    };

    // Seed the first frame plus a few keyframes so scrubbing anywhere shows
    // something close by while nearer frames stream in.
    request(hero.firstFrame, true);
    for (let step = 1; step <= 8; step += 1) {
      request(Math.round(hero.firstFrame + (step / 8) * (hero.frameCount - 1)));
    }

    if (reducedMotion) {
      return () => { disposed = true; };
    }

    let ticking = false;

    const update = () => {
      ticking = false;
      const track = trackRef.current;
      if (!track) return;
      const progress = trackProgress(track);

      const lastFrame = Math.max(hero.firstFrame, lastAvailableRef.current);
      const span = lastFrame - hero.firstFrame;
      const targetFrame = Math.round(hero.firstFrame + progress * span);
      currentFrameRef.current = targetFrame;

      if (framesRef.current.has(targetFrame)) {
        drawFrame(targetFrame);
      } else {
        let nearest: number | undefined;
        let nearestDistance = Infinity;
        for (const key of framesRef.current.keys()) {
          const distance = Math.abs(key - targetFrame);
          if (distance < nearestDistance) { nearestDistance = distance; nearest = key; }
        }
        if (nearest !== undefined) drawFrame(nearest);
      }

      request(targetFrame, true);
      for (let offset = 1; offset <= 4; offset += 1) request(targetFrame + offset);
      request(targetFrame - 1);

      chapterRefs.current.forEach((element, index) => {
        const chapter = hero.chapters[index];
        if (!element || !chapter) return;
        const opacity = chapterOpacity(progress, chapter.from, chapter.to);
        element.style.opacity = String(opacity);
        element.style.visibility = opacity > 0.01 ? "visible" : "hidden";
        element.setAttribute("aria-hidden", opacity > 0.01 ? "false" : "true");
      });
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };
    const onResize = () => {
      requestAnimationFrame(() => drawFrame(currentFrameRef.current));
      onScroll();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    update();

    return () => {
      disposed = true;
      queueRef.current = [];
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [hero, reducedMotion]);

  const chapterCopy = (chapter: CinematicSiteConfig["hero"]["chapters"][number], index: number) => (
    <>
      <p className="eyebrow">{chapter.eyebrow}</p>
      {index === 0 ? <h1>{chapter.heading}</h1> : <h2 className="hero-chapter__heading">{chapter.heading}</h2>}
      <p className="muted">{chapter.body}</p>
      {(chapter.primaryCta || chapter.secondaryCta) && (
        <p className="hero-chapter__actions">
          {chapter.primaryCta && <a className="btn" href={chapter.primaryCta.href}>{chapter.primaryCta.label}</a>}
          {chapter.secondaryCta && <a className="btn btn-secondary" href={chapter.secondaryCta.href}>{chapter.secondaryCta.label}</a>}
        </p>
      )}
    </>
  );

  if (reducedMotion) {
    // Static poster plus every chapter's copy, in normal flow.
    return (
      <section className="hero-static" aria-label={`${config.businessName} introduction`}>
        <img className="hero-static__poster" src={hero.poster} alt="" />
        <div className="hero-static__chapters">
          {hero.chapters.map((chapter, index) => (
            <div key={chapter.id} className="hero-chapter" data-align={chapter.align}>
              {chapterCopy(chapter, index)}
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      ref={trackRef}
      className="hero-track"
      style={{ height: `${hero.scrollHeightVh}vh` }}
      aria-label={`${config.businessName} introduction`}
    >
      <div className="hero-sticky">
        <canvas ref={canvasRef} className="hero-canvas" aria-hidden="true" />
        <div className="hero-scrim" aria-hidden="true" />
        {hero.chapters.map((chapter, index) => (
          <div
            key={chapter.id}
            ref={(element) => { chapterRefs.current[index] = element; }}
            className="hero-chapter hero-chapter--pinned"
            data-align={chapter.align}
            style={{ opacity: index === 0 ? 1 : 0, visibility: index === 0 ? "visible" : "hidden" }}
          >
            {chapterCopy(chapter, index)}
            {chapter.showScrollCue && <p className="hero-scroll-cue" aria-hidden="true">Scroll to discover</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** "1:1" (or "1 / 1") -> a CSS aspect-ratio value; square by default. */
function cssAspectRatio(ratio: string | undefined): string {
  const parts = (ratio ?? "1:1").split(/[:/]/).map((part) => Number(part.trim()));
  if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part) || part <= 0)) return "1 / 1";
  return `${parts[0]} / ${parts[1]}`;
}

/**
 * Product images are resolved strictly inside the configured products
 * directory: a filename with a path separator or ".." is rejected rather
 * than escaping the collection.
 */
function productImageSrc(directory: string, item: SiteProductItem): string | null {
  const filename = item.image.trim();
  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) return null;
  return `${directory}/${filename}`;
}

function ProductsRail({ config, reducedMotion }: { config: CinematicSiteConfig; reducedMotion: boolean }) {
  const { productsSection, assets } = config;
  const trackRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const aspectRatio = useMemo(() => cssAspectRatio(productsSection.imageAspectRatio), [productsSection.imageAspectRatio]);

  useEffect(() => {
    if (reducedMotion) return;
    let ticking = false;

    const update = () => {
      ticking = false;
      const track = trackRef.current;
      const rail = railRef.current;
      if (!track || !rail) return;
      const progress = trackProgress(track);
      // Measured travel: the rail's own overflow past the viewport, never a
      // hardcoded pixel distance.
      const travel = Math.max(0, rail.scrollWidth - window.innerWidth);
      rail.style.transform = `translate3d(${-progress * travel}px, 0, 0)`;
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [reducedMotion, productsSection.items.length]);

  const intro = (
    <div className="products-panel products-panel--intro">
      <p className="eyebrow">{productsSection.eyebrow}</p>
      <h2>{productsSection.heading}</h2>
      <p className="muted">{productsSection.body}</p>
    </div>
  );

  const cards = productsSection.items.map((item) => {
    const src = productImageSrc(assets.productsDirectory, item);
    return (
      <article className="products-panel products-card" key={`${item.category}-${item.name}`}>
        {src && (
          <div className="products-card__media" style={{ aspectRatio }}>
            <img src={src} alt={item.alt ?? item.name} loading="lazy" decoding="async" />
          </div>
        )}
        <p className="eyebrow">{item.category}</p>
        <h3>{item.name}</h3>
        <p className="muted">{item.description}</p>
      </article>
    );
  });

  if (reducedMotion) {
    return (
      <section id={productsSection.id} className="products-list">
        {intro}
        {cards}
      </section>
    );
  }

  return (
    <section
      id={productsSection.id}
      ref={trackRef}
      className="rail-track"
      style={{ height: `${productsSection.scrollHeightVh}vh` }}
      aria-label={productsSection.heading}
    >
      <div className="rail-sticky">
        <div ref={railRef} className="products-rail">
          {intro}
          {cards}
        </div>
      </div>
    </section>
  );
}
