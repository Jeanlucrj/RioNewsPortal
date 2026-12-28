import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { articleHref, CATEGORY_LABELS } from "@shared/article-languages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { AdminArticleItem } from "./article-editor-dialog";

const stamp = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
});

type Props = {
  articles: AdminArticleItem[];
  urgentTitle?: string;
  loading: boolean;
  failed: boolean;
  refreshing: boolean;
  refresh: () => void;
};

export function PublicationHistory({ articles, urgentTitle, loading, failed, refreshing, refresh }: Props) {
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState("Todas");
  const now = Date.now();
  const status = (a: AdminArticleItem) => a.isDraft ? "Rascunho"
    : Date.parse(a.publishedAt) > now ? "Agendada" : "Publicada";
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const rows = articles.filter(a => a.isManual && a.source === "Olá Carioca"
    && (filter === "Todas" || status(a) === filter)
    && normalize(a.title + " " + a.category).includes(normalize(term.trim())))
    .sort((a,b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <div>
        <h2 className="text-lg font-semibold">Histórico da Redação</h2>
        <p className="text-sm text-muted-foreground">Horário de Brasília · Publicação no portal</p>
      </div>
      <Button size="sm" variant="outline" disabled={refreshing} onClick={refresh}>
        <RefreshCw className="h-4 w-4 mr-2" />Atualizar
      </Button>
    </div>
    {urgentTitle && <div className="rounded-lg border border-amber-500/50 p-3 text-sm">
      <strong>Próxima pauta prioritária · Ainda não publicada</strong>
      <p className="mt-1">{urgentTitle}</p>
    </div>}
    <div className="flex flex-wrap gap-2">
      <Input type="search" className="flex-1 min-w-48" aria-label="Pesquisar histórico" placeholder="Buscar por título ou editoria" value={term} onChange={e => setTerm(e.target.value)} />
      <select className="border rounded-md bg-background text-sm px-3 h-10" aria-label="Status da matéria" value={filter} onChange={e => setFilter(e.target.value)}>
        {["Todas","Publicada","Agendada","Rascunho"].map(label => <option key={label}>{label}</option>)}
      </select>
    </div>
    {failed ? <p role="alert">Não foi possível carregar o histórico.</p> : loading ? <p>Carregando…</p>
      : !rows.length ? <p>Nenhuma matéria da Redação encontrada.</p>
      : <ul className="rounded-lg border bg-card divide-y">
        {rows.map(a => <li key={a.id} className="grid gap-2 p-4 md:grid-cols-[9rem_1fr_7rem_6rem] md:items-center text-sm">
          <time dateTime={a.publishedAt} className="text-muted-foreground">{stamp.format(new Date(a.publishedAt))}</time>
          <div className="min-w-0 break-words">
            <p className="font-medium">{a.title}</p>
            <span className="text-muted-foreground">{CATEGORY_LABELS.pt[a.category] || a.category}</span>
            {a.tags?.includes("urgente") && <Badge variant="outline" className="ml-2">Urgente</Badge>}
          </div>
          <Badge className="w-fit" variant={status(a) === "Publicada" ? "default" : "secondary"}>{status(a)}</Badge>
          {status(a) === "Publicada" && <a className="inline-flex items-center gap-1 text-primary hover:underline" target="_blank" rel="noopener noreferrer"
            href={articleHref(a.slug || a.id, "pt")}>Ver no site <ExternalLink className="h-3.5 w-3.5" /></a>}
        </li>)}
      </ul>}
  </section>;
}
