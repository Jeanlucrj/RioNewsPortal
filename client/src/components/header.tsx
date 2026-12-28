import { Link, useLocation } from "wouter";
import { Search, Menu, Globe, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { useState, useEffect } from "react";
import { SearchModal } from "@/components/search-modal";
import { BreakingNewsTicker } from "@/components/breaking-news-ticker";
import { WeatherWidget } from "@/components/weather-widget";
import { SportsScores } from "@/components/sports-scores";
import { BrandLogo } from "@/components/brand-logo";
import { useLanguage, prefetchCategory, type SupportedLang } from "@/lib/i18n";
import { ALL_LANGS, LANG_META } from "@shared/article-languages";
import type { NewsCategory } from "@shared/schema";

const SHOW_SPORTS_SCORES = false;

const METRO_SHORT_LABELS: Record<SupportedLang, string> = {
  pt: "Metropolitana",
  en: "Metro",
  es: "Metro",
  it: "Metro",
  fr: "Métro",
  ru: "Агломер.",
  zh: "大都市",
  hi: "मेट्रो",
};

const categoryIds: { id: NewsCategory; color: string; shortLabel?: Record<SupportedLang, string>; isMetro?: boolean }[] = [
  { id: "cidade", color: "primary" },
  { id: "cultura", color: "cultura" },
  { id: "esportes", color: "esportes" },
  { id: "shows", color: "shows" },
  { id: "vida-noturna", color: "vida-noturna" },
  { id: "gastronomia", color: "gastronomia" },
  { id: "internacional", color: "internacional" },
  { id: "geral", color: "primary" },
  {
    id: "regiao-metropolitana",
    color: "regiao-metropolitana",
    shortLabel: METRO_SHORT_LABELS,
    isMetro: true,
  },
];

export function Header() {
  const [location] = useLocation();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const { lang, setLang, t, categoryLabel } = useLanguage();

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isActive = (path: string) => location === path;

  return (
    <>
      <header
        className={`sticky top-0 z-50 border-b transition-all duration-300 ${
          isScrolled
            ? "backdrop-blur-2xl bg-background/90 border-border/80 shadow-[0_8px_30px_rgb(0,0,0,0.08)] dark:shadow-[0_10px_34px_rgb(0,0,0,0.45)]"
            : "backdrop-blur-xl bg-background/75 border-border/60"
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-4 max-[350px]:px-2 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-3 max-[350px]:gap-1">
            <Link
              href="/"
              data-testid="link-home"
              className="shrink-0"
              aria-label={`Olá Carioca — ${t("nav.home")}`}
            >
              <BrandLogo size="md" />
            </Link>

            <nav className="hidden xl:flex flex-1 items-center justify-center gap-0.5 2xl:gap-1 min-w-0 px-2">
              {categoryIds.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/categoria/${cat.id}`}
                  onMouseEnter={() => prefetchCategory(cat.id, lang)}
                  onFocus={() => prefetchCategory(cat.id, lang)}
                  className={`shrink-0 ${cat.isMetro ? "border-l border-border/70 pl-1.5 ml-1" : ""}`}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`relative px-2 2xl:px-2.5 text-[13px] 2xl:text-sm whitespace-nowrap ${
                      cat.isMetro
                        ? "font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-500 dark:hover:text-rose-300"
                        : isActive(`/categoria/${cat.id}`)
                          ? "text-foreground"
                          : ""
                    }`}
                    data-testid={`link-category-${cat.id}`}
                    title={categoryLabel(cat.id)}
                  >
                    {cat.shortLabel ? (
                      <>
                        <span className="2xl:hidden">{cat.shortLabel[lang]}</span>
                        <span className="hidden 2xl:inline">{categoryLabel(cat.id)}</span>
                      </>
                    ) : (
                      categoryLabel(cat.id)
                    )}
                    {isActive(`/categoria/${cat.id}`) && (
                      <span
                        className="absolute bottom-0 left-0 right-0 h-0.5"
                        style={{
                          backgroundColor: `hsl(var(--${cat.color}))`,
                        }}
                      />
                    )}
                  </Button>
                </Link>
              ))}
            </nav>

            <div className="flex items-center gap-1 max-[350px]:gap-0 shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold"
                    data-testid="button-lang-switcher"
                    aria-label="Language"
                  >
                    <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>{LANG_META[lang].short}</span>
                    <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {ALL_LANGS.map((code) => (
                    <DropdownMenuItem
                      key={code}
                      onClick={() => setLang(code)}
                      data-testid={`button-lang-${code}`}
                      className="flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-muted-foreground w-6">
                          {LANG_META[code].short}
                        </span>
                        <span>{LANG_META[code].nativeName}</span>
                      </span>
                      {lang === code && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <WeatherWidget />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsSearchOpen(true)}
                data-testid="button-search"
                aria-label={t("nav.search")}
              >
                <Search className="h-5 w-5" />
              </Button>
              <ThemeToggle />

              <Button
                variant="ghost"
                size="icon"
                className="xl:hidden"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                data-testid="button-menu"
                aria-label={t("nav.menu")}
              >
                <Menu className="h-5 w-5" />
              </Button>
            </div>
          </div>

          {isMobileMenuOpen && (
            <nav className="xl:hidden py-4 space-y-2">
              <div className="pb-2 border-b">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2 px-1">
                  <Globe className="h-3.5 w-3.5" />
                  <span>{LANG_META[lang].nativeName}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {ALL_LANGS.map((code) => (
                    <Button
                      key={code}
                      variant={lang === code ? "default" : "outline"}
                      size="sm"
                      className="h-8 px-2 text-xs justify-start gap-1.5"
                      onClick={() => {
                        setLang(code);
                        setIsMobileMenuOpen(false);
                      }}
                    >
                      <span className="opacity-70 font-semibold">{LANG_META[code].short}</span>
                      <span className="truncate">{LANG_META[code].nativeName}</span>
                    </Button>
                  ))}
                </div>
              </div>
              {categoryIds.map((cat) => (
                <div key={cat.id}>
                  {cat.isMetro && <div className="my-2 border-t border-border/60" />}
                  <Link href={`/categoria/${cat.id}`}>
                    <Button
                      variant="ghost"
                      className={`w-full justify-start ${isActive(`/categoria/${cat.id}`) ? "bg-accent" : ""} ${
                        cat.isMetro
                          ? "font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-500 dark:hover:text-rose-300"
                          : ""
                      }`}
                      onClick={() => setIsMobileMenuOpen(false)}
                      data-testid={`link-mobile-category-${cat.id}`}
                    >
                      {categoryLabel(cat.id)}
                    </Button>
                  </Link>
                </div>
              ))}
            </nav>
          )}
        </div>
      </header>
      {SHOW_SPORTS_SCORES && <SportsScores />}
      <BreakingNewsTicker excludeCategory="esportes" />
      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  );
}
