import { CheckCircle2, AlertTriangle, XCircle, Globe, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

interface DiscoverChecklistProps {
  title: string;
  slug: string;
  description: string;
  content: string;
  imageUrl: string;
  category: string;
  tags: string[];
  imageDimensions?: { width: number; height: number } | null;
}

const categoryLabels: Record<string, string> = {
  cidade: "Cidade",
  geral: "Geral",
  esportes: "Esportes",
  cultura: "Cultura",
  shows: "Shows",
  gastronomia: "Gastronomia",
  internacional: "Internacional",
  "vida-noturna": "Vida Noturna",
};

function countWords(html: string): number {
  const plain = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return plain ? plain.split(" ").length : 0;
}

function countH2(html: string): number {
  const matches = html.match(/<h2\b[^>]*>/gi);
  return matches ? matches.length : 0;
}

type CheckStatus = "ok" | "warn" | "fail";

interface CheckItem {
  label: string;
  detail: string;
  status: CheckStatus;
  points: number;
  maxPoints: number;
}

export function calculateDiscoverChecks({
  title,
  slug,
  description,
  content,
  imageUrl,
  tags,
  imageDimensions,
}: Omit<DiscoverChecklistProps, "category">) {
  const titleLen = title.trim().length;
  const descLen = description.trim().length;
  const words = countWords(content);
  const h2Count = countH2(content);
  const hasImage = Boolean(imageUrl && /^https?:\/\//i.test(imageUrl.trim()));
  const imgWidth = imageDimensions?.width ?? 0;

  const items: CheckItem[] = [
    {
      label: "Título Discover",
      detail: `${titleLen} caracteres (ideal: 50–85)`,
      status: titleLen >= 50 && titleLen <= 85 ? "ok" : titleLen >= 30 ? "warn" : "fail",
      points: titleLen >= 50 && titleLen <= 85 ? 18 : titleLen >= 30 ? 9 : 0,
      maxPoints: 18,
    },
    {
      label: "Lead / Meta Description",
      detail: `${descLen} caracteres (ideal: 100–165)`,
      status: descLen >= 100 && descLen <= 165 ? "ok" : descLen >= 50 ? "warn" : "fail",
      points: descLen >= 100 && descLen <= 165 ? 12 : descLen >= 50 ? 6 : 0,
      maxPoints: 12,
    },
    {
      label: "Profundidade do texto",
      detail: `${words} palavras (~${Math.max(1, Math.round(words / 200))} min de leitura · ideal ≥ 450)`,
      status: words >= 450 ? "ok" : words >= 300 ? "warn" : "fail",
      points: words >= 450 ? 20 : words >= 300 ? 12 : 0,
      maxPoints: 20,
    },
    {
      label: "Subtítulos escaneáveis (<h2>)",
      detail: `${h2Count} subtítulo(s) (ideal: ≥ 2)`,
      status: h2Count >= 2 ? "ok" : h2Count === 1 ? "warn" : "fail",
      points: h2Count >= 2 ? 12 : h2Count === 1 ? 6 : 0,
      maxPoints: 12,
    },
    {
      label: "Imagem de capa ≥ 1200 px",
      detail: !hasImage
        ? "Adicione uma URL de imagem de capa"
        : imgWidth > 0
          ? `${imgWidth}×${imageDimensions?.height} px ${imgWidth >= 1200 ? "(alta resolução)" : "(abaixo de 1200 px)"}`
          : "URL informada (aguardando leitura de dimensões)",
      status: !hasImage ? "fail" : imgWidth >= 1200 ? "ok" : imgWidth > 0 ? "warn" : "warn",
      points: !hasImage ? 0 : imgWidth >= 1200 ? 20 : 10,
      maxPoints: 20,
    },
    {
      label: "Slug limpo (URL SEO)",
      detail: slug ? `/noticia/${slug}` : "Será gerado automaticamente ao salvar",
      status: slug && /^[a-z0-9-]+$/.test(slug) ? "ok" : "warn",
      points: slug && /^[a-z0-9-]+$/.test(slug) ? 10 : 5,
      maxPoints: 10,
    },
    {
      label: "Tags",
      detail: `${tags.length} tag(s) (ideal: ≥ 3)`,
      status: tags.length >= 3 ? "ok" : tags.length >= 1 ? "warn" : "fail",
      points: tags.length >= 3 ? 8 : tags.length >= 1 ? 4 : 0,
      maxPoints: 8,
    },
  ];

  const score = items.reduce((sum, item) => sum + item.points, 0);
  return { score, items, words, h2Count };
}

export function DiscoverChecklist(props: DiscoverChecklistProps) {
  const { score, items } = calculateDiscoverChecks(props);
  const statusLabel =
    score >= 80 ? "Pronto p/ Discover" : score >= 50 ? "Ajustes recomendados" : "Incompleto";
  const statusClass =
    score >= 80
      ? "bg-green-500/15 text-green-700 dark:text-green-300 border-green-500/30"
      : score >= 50
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
        : "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30";

  const renderIcon = (status: CheckStatus) => {
    if (status === "ok") return <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />;
    if (status === "warn") return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />;
    return <XCircle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />;
  };

  return (
    <div className="space-y-4">
      {/* Score card */}
      <div className="rounded-lg border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Score Discover & SEO
            </p>
            <p className="text-2xl font-bold tabular-nums">{score}/100</p>
          </div>
          <Badge variant="outline" className={statusClass}>
            {statusLabel}
          </Badge>
        </div>
        <Progress value={score} className="h-2" />
        <ul className="space-y-2 pt-1">
          {items.map((item) => (
            <li key={item.label} className="flex items-start gap-2 text-xs">
              {renderIcon(item.status)}
              <div className="min-w-0">
                <p className="font-medium text-foreground">{item.label}</p>
                <p className="text-muted-foreground break-all">{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Google Search snippet preview */}
      <div className="rounded-lg border bg-card p-4 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1">
          <Globe className="h-3.5 w-3.5" />
          Prévia no Google Busca
        </div>
        <p className="text-xs text-muted-foreground truncate">
          odiariocarioca.com.br › noticia › {props.slug || "slug-da-materia"}
        </p>
        <p className="text-sm font-semibold text-blue-600 dark:text-blue-400 line-clamp-1">
          {props.title || "Título da matéria no Diário do Carioca"}
        </p>
        <p className="text-xs text-muted-foreground line-clamp-2">
          {props.description || "O lead da matéria aparece aqui nos resultados de busca."}
        </p>
      </div>

      {/* Google Discover mobile card preview */}
      <div className="rounded-lg border bg-card p-4 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Smartphone className="h-3.5 w-3.5" />
          Prévia Google Discover (Mobile)
        </div>
        <div className="mx-auto max-w-[290px] overflow-hidden rounded-2xl border bg-background shadow-sm">
          <div className="aspect-[16/9] w-full bg-muted overflow-hidden">
            {props.imageUrl ? (
              <img
                src={props.imageUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                Capa 16:9 (≥ 1200 px)
              </div>
            )}
          </div>
          <div className="p-3 space-y-2">
            <p className="text-[14px] font-semibold leading-snug line-clamp-3">
              {props.title || "Seu título Discover aparecerá aqui em destaque no feed Android/Chrome"}
            </p>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-medium text-foreground/80">
                Diário do Carioca · agora
              </span>
              <span className="rounded bg-muted px-1.5 py-0.5 capitalize">
                {categoryLabels[props.category] || props.category}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
