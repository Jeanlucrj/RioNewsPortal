import { useEffect, useRef } from "react";
import { useLanguage } from "@/lib/i18n";

const ADSENSE_CLIENT = import.meta.env.VITE_ADSENSE_CLIENT as string | undefined;
let adsenseScriptInjected = false;

function ensureAdSenseScript(client: string) {
  if (adsenseScriptInjected || typeof document === "undefined") return;
  const existing = document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]');
  if (existing) {
    adsenseScriptInjected = true;
    return;
  }
  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  document.head.appendChild(script);
  adsenseScriptInjected = true;
}

interface AdSlotProps {
  slot?: string;
  format?: "banner" | "in-article" | "rectangle";
  className?: string;
}

export function AdSlot({ slot, format = "in-article", className = "" }: AdSlotProps) {
  const pushedRef = useRef(false);
  const { t } = useLanguage();

  useEffect(() => {
    if (!ADSENSE_CLIENT || !slot || pushedRef.current) return;
    ensureAdSenseScript(ADSENSE_CLIENT);
    try {
      const ads = ((window as any).adsbygoogle = (window as any).adsbygoogle || []);
      ads.push({});
      pushedRef.current = true;
    } catch {
      // Ad blockers or duplicate pushes should never break article rendering
    }
  }, [slot]);

  if (!ADSENSE_CLIENT || !slot) {
    return null;
  }

  const minHeight = format === "banner" ? "min-h-[100px]" : "min-h-[250px]";
  const isFluid = format === "in-article";

  return (
    <aside
      aria-label={t("ad.label")}
      className={`my-6 flex flex-col items-center justify-center rounded-md border border-border/50 bg-muted/20 px-2 py-3 ${minHeight} ${className}`}
    >
      <span className="mb-1.5 text-[11px] uppercase tracking-wider text-muted-foreground/70">
        {t("ad.label")}
      </span>
      <ins
        className="adsbygoogle block w-full"
        style={{ display: "block", textAlign: isFluid ? "center" : undefined }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={slot}
        data-ad-format={isFluid ? "fluid" : "auto"}
        data-ad-layout={isFluid ? "in-article" : undefined}
        data-full-width-responsive={!isFluid ? "true" : undefined}
      />
    </aside>
  );
}
