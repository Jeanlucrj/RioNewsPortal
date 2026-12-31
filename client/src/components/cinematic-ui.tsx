import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { NewsArticle, PhotoMotion } from "@shared/schema";
import { FALLBACK_RIO_IMAGE, getDefaultImage } from "@/lib/image-service";
import { useLanguage } from "@/lib/i18n";

export function isNewsroomArticle(article: Pick<NewsArticle, "isManual" | "source">): boolean {
  return Boolean(
    article.isManual || article.source === "Olá Carioca" || article.source === "Diário do Carioca"
  );
}

interface EditorialVideoResponse {
  videoUrl: string | null;
  posterUrl?: string | null;
  width?: number;
  height?: number;
  duration?: number;
  provider?: "pexels" | "pixabay";
  query?: string;
}

/** Guides with their own hosted clip, keyed by tag, instead of a stock video picked by the API. */
const GUIDE_VIDEOS: Record<string, string> = {
  // Carlos Leandro Ramos / Pexels (35933207)
  "o-que-fazer-no-rio": "/videos/guia-rio-corcovado-v1.mp4",
  // Pixabay (250307)
  "reveillon-2027": "/videos/guia-rio-reveillon-v1.mp4",
  // Pixabay (151031)
  "carnaval-2027": "/videos/guia-rio-carnaval-v1.mp4",
  // WeStarMoney Rec / Pexels (29361041)
  "shows-rio": "/videos/guia-rio-shows-v1.mp4",
  // Antoni Shkraba / Pexels (7986423)
  "eventos-culturais": "/videos/guia-rio-cultura-v1.mp4",
};

function getGuideVideo(tags: NewsArticle["tags"]): string | null {
  if (!tags?.includes("guia-rio")) return null;
  const tag = tags.map(t => t.replace(/^(carnaval|reveillon)-20\d{2}$/, "$1-2027")).find(t => GUIDE_VIDEOS[t]);
  return tag ? GUIDE_VIDEOS[tag] : null;
}

export function useEditorialVideo(
  article: Pick<NewsArticle, "id" | "category" | "title" | "isManual" | "source" | "tags" | "guideUpdate">,
  enabled = true
) {
  const isRedacao = isNewsroomArticle(article);
  const guideVideo = article.guideUpdate?.videoUrl || getGuideVideo(article.tags);
  const { data, isLoading } = useQuery<EditorialVideoResponse>({
    queryKey: ["/api/media/editorial-video", "v6", article.id],
    queryFn: () =>
      fetch(`/api/media/editorial-video?id=${encodeURIComponent(article.id)}&v=6`).then((r) =>
        r.ok ? r.json() : { videoUrl: null }
      ),
    staleTime: (query) => (query.state.data?.videoUrl ? 30 * 60 * 1000 : 5 * 60 * 1000),
    retry: 1,
    enabled: enabled && isRedacao && !guideVideo,
  });

  if (guideVideo) return { videoUrl: enabled ? guideVideo : null, isLoading: false };
  return { videoUrl: data?.videoUrl ?? null, isLoading };
}

// Keep the subject anchored when object-cover crops a wide image on mobile.
export function cameraStyle(plan?: PhotoMotion): CSSProperties {
  const { x = 50, y = 45, shot = "reveal" } = plan ?? {};
  const pan = shot === "pan-left" ? 1 : shot === "pan-right" ? -1 : 0;
  const portrait = shot === "portrait";
  // Follow the planned focal point through a curved dolly shot. Leave crop
  // margin at each keyframe for the perspective change and lateral travel.
  const direction = pan || (x < 50 ? -1 : 1);
  const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
  const dx = pan ? -8 * pan : clamp((50 - x) * .32 - 5 * direction, 11);
  const dy = clamp((50 - y) * .28 - 3, 8);
  const frame = (tx: number, ty: number, zoom: number, yaw: number, pitch: number) => {
    const travel = (v: number, unit: string) => `calc(${v}${unit} * var(--camera-strength, 1))`;
    return [
      "perspective(1900px)",
      `translate3d(${travel(tx, "%")}, ${travel(ty, "%")}, 0)`,
      `rotateY(${travel(yaw, "deg")}) rotateX(${travel(pitch, "deg")})`,
      `scale(calc(1 + ${zoom} * var(--camera-strength, 1)))`,
    ].join(" ");
  };
  const close = portrait
    ? frame(clamp((50 - x) * .14, 6), clamp((50 - y) * .14, 6), .21, 0, 0)
    : frame(dx, dy, pan ? .32 : .46, 3 * direction, -2);
  const arc = portrait
    ? frame(clamp((50 - x) * .08, 3), clamp((50 - y) * .08, 3), .12, 0, 0)
    : frame(dx * .5 + (pan ? 4 : 2) * direction, dy * .5 + 3, pan ? .24 : .22, .6 * direction, .5);
  const wide = portrait ? frame(0, 0, .03, 0, 0)
    : frame((pan ? 8 : 1) * direction, 0, pan ? .25 : .06, -direction, 0);
  return {
    objectPosition: `${x}% ${y}%`,
    "--camera-start": shot === "approach" ? wide : close,
    "--camera-arc": arc,
    "--camera-end": shot === "approach" ? close : wide,
  } as CSSProperties;
}

interface EditorialVideoLayerProps {
  article: Pick<NewsArticle, "id" | "category" | "title" | "description" | "isManual" | "source" | "tags" | "guideUpdate" | "photoMotion">;
  posterUrl: string;
  active?: boolean;
  eager?: boolean;
  showBadge?: boolean;
  badgeClassName?: string;
  className?: string;
  imgClassName?: string;
}

export function EditorialVideoLayer({
  article,
  posterUrl,
  active = true,
  eager = false,
  showBadge = false,
  badgeClassName = "top-3 right-3",
  className = "",
  imgClassName = "",
}: EditorialVideoLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [inView, setInView] = useState(eager);
  const [videoReady, setVideoReady] = useState(false);
  const [failedPoster, setFailedPoster] = useState("");
  const newsroom = isNewsroomArticle(article);
  const { t } = useLanguage();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eager]);

  const { videoUrl } = useEditorialVideo(article, active && inView);

  useEffect(() => {
    setVideoReady(false);
  }, [videoUrl, active, inView]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    vid.defaultMuted = true;
    vid.muted = true;
    vid.playsInline = true;
    if (active && inView) {
      const p = vid.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (vid.readyState >= 2) setVideoReady(true);
        }).catch(() => {});
      }
    } else {
      vid.pause();
    }
  }, [videoUrl, active, inView]);

  return (
    <div ref={containerRef} className={`relative overflow-hidden ${className}`}>
      <img
        key={posterUrl}
        src={posterUrl}
        alt={article.title}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        decoding="async"
        style={newsroom ? {
          ...cameraStyle(failedPoster === posterUrl ? undefined : article.photoMotion),
          animationPlayState: videoReady ? "paused" : "running",
        } : undefined}
        className={`w-full h-full object-cover object-center ${
          active && inView ? (newsroom ? "editorial-camera" : "ken-burns-cinematic") : ""
        } ${imgClassName}`}
        onLoad={(e) => {
          const img = e.currentTarget;
          if ((img.naturalWidth <= 10 || img.naturalHeight <= 10) && !img.dataset.fallbackApplied) {
            setFailedPoster(posterUrl);
            img.dataset.fallbackApplied = "1";
            const fallback = getDefaultImage(article.category, article.title, article.description);
            img.src = img.src === fallback ? FALLBACK_RIO_IMAGE : fallback;
          }
        }}
        onError={(e) => {
          const img = e.currentTarget;
          if (img.dataset.fallbackApplied) return;
          setFailedPoster(posterUrl);
          img.dataset.fallbackApplied = "1";
          const fallback = getDefaultImage(article.category, article.title, article.description);
          img.src = img.src === fallback ? FALLBACK_RIO_IMAGE : fallback;
        }}
      />

      {videoUrl && active && inView && (
        <video
          ref={videoRef}
          src={videoUrl}
          poster={posterUrl}
          autoPlay
          muted
          loop
          playsInline
          preload={eager ? "auto" : "metadata"}
          onPlaying={() => setVideoReady(true)}
          onTimeUpdate={() => {
            if (!videoReady && videoRef.current && videoRef.current.currentTime > 0) {
              setVideoReady(true);
            }
          }}
          onCanPlay={() => {
            const v = videoRef.current;
            if (v) {
              v.muted = true;
              v.play().catch(() => {});
            }
          }}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 pointer-events-none ${
            videoReady ? "opacity-100" : "opacity-0"
          }`}
        />
      )}

      {showBadge && videoReady && (
        <span className={`absolute ${badgeClassName} z-10 backdrop-blur-md bg-black/50 border border-white/20 text-white/95 text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full flex items-center gap-1.5 pointer-events-none shadow-md`}>
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
          {t("video.badge")}
        </span>
      )}
    </div>
  );
}

interface TiltCard3DProps {
  children: ReactNode;
  className?: string;
}

export function TiltCard3D({ children, className = "" }: TiltCard3DProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const nx = px - 0.5;
    const ny = py - 0.5;

    el.style.transform = `perspective(900px) rotateX(${(-ny * 9).toFixed(2)}deg) rotateY(${(
      nx * 9
    ).toFixed(2)}deg) translate3d(0, -6px, 0)`;
    el.style.setProperty("--spot-x", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--spot-y", `${(py * 100).toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "";
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`tilt-card-3d rounded-[inherit] ${className}`}
    >
      {children}
      <div className="tilt-card-3d-spotlight rounded-[inherit]" aria-hidden="true" />
    </div>
  );
}

interface RevealOnScrollProps {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}

export function RevealOnScroll({ children, delayMs = 0, className = "" }: RevealOnScrollProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        threshold: 0.06,
        rootMargin: "0px 0px -24px 0px",
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`scroll-reveal ${visible ? "scroll-reveal-visible" : ""} ${className}`}
      style={{ "--reveal-delay": `${delayMs}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

export function ReadingProgressBar() {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const el = barRef.current;
      if (!el) return;
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - doc.clientHeight;
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      el.style.transform = `scaleX(${progress})`;
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <div className="fixed top-0 left-0 right-0 z-[60] h-[3px] pointer-events-none" aria-hidden="true">
      <div
        ref={barRef}
        className="h-full w-full origin-left reading-progress-bar"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}
