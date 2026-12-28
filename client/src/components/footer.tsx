import { articleHref } from "@shared/article-languages";
import { Link } from "wouter";
import { Facebook, Instagram } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BreakingNewsTicker } from "@/components/breaking-news-ticker";
import { BrandLogo } from "@/components/brand-logo";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useLanguage, prefetchArticle } from "@/lib/i18n";

const RIO_GUIDES = [
  {
    slug: "reveillon-rio-de-janeiro-2027-shows-praias-dicas",
    pt: "Réveillon Rio 2027",
    en: "Rio New Year's Eve 2027",
    es: "Año Nuevo Río 2027",
    it: "Capodanno 2027 a Rio",
    fr: "Nouvel An 2027 à Rio",
    ru: "Новый год 2027 в Рио",
    zh: "2027 年里约跨年夜",
    hi: "रियो में नववर्ष 2027",
  },
  {
    slug: "shows-no-rio-de-janeiro-agenda-casas-ingressos",
    pt: "Shows no Rio",
    en: "Concerts in Rio",
    es: "Shows en Río",
    it: "Concerti a Rio",
    fr: "Concerts à Rio",
    ru: "Концерты в Рио",
    zh: "里约演唱会",
    hi: "रियो में संगीत कार्यक्रम",
  },
  {
    slug: "eventos-culturais-rio-de-janeiro-agenda-por-bairro",
    pt: "Eventos Culturais",
    en: "Cultural Events",
    es: "Eventos Culturales",
    it: "Eventi culturali",
    fr: "Événements culturels",
    ru: "Культурные события",
    zh: "文化活动",
    hi: "सांस्कृतिक कार्यक्रम",
  },
  {
    slug: "carnaval-rio-de-janeiro-2027-blocos-desfiles-sapucai",
    pt: "Carnaval Rio 2027",
    en: "Rio Carnival 2027",
    es: "Carnaval Río 2027",
    it: "Carnevale di Rio 2027",
    fr: "Carnaval de Rio 2027",
    ru: "Карнавал в Рио 2027",
    zh: "2027 年里约狂欢节",
    hi: "रियो कार्निवल 2027",
  },
  {
    slug: "baladas-no-rio-de-janeiro-melhores-points-vida-noturna",
    pt: "Baladas e Vida Noturna",
    en: "Nightlife & Clubs",
    es: "Vida Nocturna",
    it: "Discoteche e vita notturna",
    fr: "Clubs et vie nocturne",
    ru: "Клубы и ночная жизнь",
    zh: "夜店与夜生活",
    hi: "नाइटक्लब और नाइटलाइफ़",
  },
  {
    slug: "o-que-fazer-no-rio-de-janeiro-guia-completo",
    pt: "O que Fazer no Rio",
    en: "What to Do in Rio",
    es: "Qué Hacer en Río",
    it: "Cosa fare a Rio",
    fr: "Que faire à Rio ?",
    ru: "Чем заняться в Рио",
    zh: "里约游玩攻略",
    hi: "रियो में क्या करें",
  },
] as const;

export function Footer() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { lang, t, categoryLabel } = useLanguage();

  const handleSubscribe = async () => {
    if (!email || !email.includes('@')) {
      toast({
        title: t("footer.invalidEmail"),
        description: t("footer.invalidEmailDesc"),
        variant: "destructive"
      });
      return;
    }

    setLoading(true);
    try {
      await apiRequest("POST", "/api/newsletter/subscribe", { email, lang });
      toast({
        title: t("footer.subSuccess"),
        description: t("footer.subSuccessDesc"),
      });
      setEmail("");
    } catch {
      toast({
        title: t("footer.subError"),
        description: t("footer.subErrorDesc"),
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <BreakingNewsTicker category="esportes" label={t("ticker.sports")} />
      <footer className="bg-card border-t mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
            <div>
              <Link href="/" className="inline-block mb-4">
                <BrandLogo size="md" />
              </Link>
              <p className="text-sm text-muted-foreground">
                {t("footer.tagline")}
              </p>
            </div>

            <div>
              <h4 className="font-semibold mb-4">{t("footer.categories")}</h4>
              <nav className="space-y-2">
                {(["cidade", "cultura", "esportes", "shows", "gastronomia", "vida-noturna", "regiao-metropolitana"] as const).map((cat) => (
                  <Link
                    key={cat}
                    href={`/categoria/${cat}`}
                    className={`block text-sm hover:text-foreground ${
                      cat === "regiao-metropolitana"
                        ? "font-medium text-rose-600 dark:text-rose-400"
                        : "text-muted-foreground"
                    }`}
                    data-testid={`link-footer-${cat}`}
                  >
                    {categoryLabel(cat)}
                  </Link>
                ))}
              </nav>
            </div>

            <div>
              <h4 className="font-semibold mb-4">{t("footer.guides")}</h4>
              <nav className="space-y-2" aria-label={t("footer.guides")}>
                {RIO_GUIDES.map((g) => (
                  <Link
                    key={g.slug}
                    href={articleHref(g.slug, lang)}
                    onMouseEnter={() => prefetchArticle(g.slug, lang)}
                    className="block text-sm text-muted-foreground hover:text-foreground"
                  >
                    {g[lang]}
                  </Link>
                ))}
              </nav>
            </div>

            <div>
              <h4 className="font-semibold mb-4">{t("footer.social")}</h4>
              <div className="flex gap-2">
                <Button variant="outline" size="icon" asChild data-testid="button-social-instagram">
                  <a href="https://www.instagram.com/olacarioca.oficial/" target="_blank" rel="noopener noreferrer" aria-label="Instagram @olacarioca.oficial">
                    <Instagram className="h-5 w-5" />
                  </a>
                </Button>
                <Button variant="outline" size="icon" asChild data-testid="button-social-facebook">
                  <a href="https://www.facebook.com/olacarioca.oficial" target="_blank" rel="noopener noreferrer" aria-label="Facebook Olá Carioca">
                    <Facebook className="h-5 w-5" />
                  </a>
                </Button>
              </div>
            </div>

            <div>
              <h4 className="font-semibold mb-4">{t("footer.newsletter")}</h4>
              <p className="text-sm text-muted-foreground mb-3">
                {t("footer.newsletterDesc")}
              </p>
              <div className="flex gap-2">
                <Input
                  type="email"
                  placeholder={t("footer.emailPlaceholder")}
                  className="text-sm"
                  data-testid="input-newsletter"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                />
                <Button size="sm" data-testid="button-subscribe" onClick={handleSubscribe} disabled={loading}>
                  {loading ? "..." : t("footer.subscribe")}
                </Button>
              </div>
            </div>
          </div>

          <div className="border-t mt-8 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
            <p className="flex items-center gap-2">
              <svg
                role="img"
                aria-label={lang === "en" ? "Brazil" : "Brasil"}
                viewBox="0 0 40 28"
                width="20"
                height="14"
                className="shrink-0 rounded-sm"
              >
                <rect width="40" height="28" fill="#009c3b" />
                <path d="M3.4 14 20 3.4 36.6 14 20 24.6Z" fill="#ffdf00" />
                <circle cx="20" cy="14" r="7" fill="#002776" />
                <path d="M13.5 11.4Q20 10.6 26.8 15.6" fill="none" stroke="white" />
                <g fill="white">
                  <circle cx="22.5" cy="10.8" r=".55" />
                  <circle cx="15.5" cy="14" r=".55" />
                  <circle cx="18" cy="16" r=".5" />
                  <circle cx="20.5" cy="15" r=".55" />
                  <circle cx="20.5" cy="17.5" r=".5" />
                  <circle cx="23.5" cy="16.5" r=".55" />
                </g>
              </svg>
              <span className="text-balance">&copy; {new Date().getFullYear()} Olá Carioca. {t("footer.rights")}</span>
            </p>
            <nav className="flex flex-wrap items-center justify-center gap-4" aria-label="Links institucionais">
              <Link href="/sobre" className="hover:text-foreground">{t("footer.about")}</Link>
              <Link href="/contato" className="hover:text-foreground">{t("footer.contact")}</Link>
              <Link href="/privacidade" className="hover:text-foreground">{t("footer.privacy")}</Link>
              <Link href="/termos" className="hover:text-foreground">{t("footer.terms")}</Link>
            </nav>
          </div>
        </div>
      </footer>
    </>
  );
}
