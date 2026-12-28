import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Item = { id: string; title: string; published: string; versions: {
  lang: string; url: string | null; readings: { sitemap: string; first: string; last: string }[];
}[] };
const format = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
});
const date = (s: string) => format.format(new Date(s));

export function GoogleDeliveries() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const { data, isError, isFetching, refetch } = useQuery<{ items: Item[]; checkedAt: string; latest: Record<string, string> }>({
    queryKey: ["/api/admin/seo/google-deliveries"], staleTime: 0, refetchInterval: 60000,
  });
  const versions = data?.items.flatMap(a => a.versions) || [];
  const urls = versions.filter(v => v.url);
  const sent = urls.filter(v => v.readings.length).length;
  const items = (data?.items || []).filter(a => a.title.toLowerCase().includes(search.trim().toLowerCase()))
    .map(a => ({ ...a, versions: a.versions.filter(v => filter === "all" || (!v.url ? "translation" : v.readings.length ? "sent" : "pending") === filter) }))
    .filter(a => a.versions.length);
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <h2 className="text-lg font-semibold">Entregas ao Google</h2>
      <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
        <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Atualizar
      </Button>
    </div>
    <p className="text-sm text-muted-foreground">Horário de Brasília. A entrega é registrada quando o Googlebot verificado recebe o sitemap com a URL. A indexação é uma etapa posterior.</p>
    {isError || (!data && !isFetching) ? <p role="alert">Não foi possível carregar o histórico. Tente atualizar.</p> :
    !data ? <p>Carregando entregas…</p> : <>
      <div className="rounded-lg border bg-card p-3 text-sm space-y-1">
        <strong>Última leitura confirmada pelo Google por sitemap</strong>
        {["/sitemap.xml", "/sitemap-news.xml"].map(path => <div key={path}>
          <a href={path} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{path}</a>
          {" · "}{data.latest[path] ? date(data.latest[path]) : "Aguardando primeira leitura"}
        </div>)}
        <div className="text-xs text-muted-foreground">Painel consultado em {date(data.checkedAt)} · Atualização a cada minuto</div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        {[["Matérias da redação", data.items.length], ["URLs no sitemap", urls.length], ["URLs entregues", sent], ["Aguardando leitura", urls.length - sent], ["Traduções pendentes", versions.length - urls.length]].map(([key, n]) =>
          <div key={key} className="rounded-lg border bg-card p-3"><div className="text-sm text-muted-foreground">{key}</div><strong className="text-xl">{n}</strong></div>)}
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <Input aria-label="Buscar por título" placeholder="Buscar por título…" value={search} onChange={e => setSearch(e.target.value)} />
        <select className="rounded-md border bg-background px-3 h-10 text-sm" aria-label="Filtrar entregas" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Todas as URLs</option><option value="sent">Entregues</option><option value="pending">Aguardando leitura</option><option value="translation">Traduções pendentes</option>
        </select>
      </div>
      {!items.length && <p>Nenhuma matéria encontrada.</p>}
      {items.map(a => <article key={a.id} className="rounded-lg border bg-card p-4 space-y-2 text-sm">
        <h3 className="font-semibold break-words">{a.title}</h3>
        <div className="text-muted-foreground">Publicada em {date(a.published)}</div>
        {a.versions.map(v => <div key={v.lang} className="grid grid-cols-[54px_1fr] items-start border-t pt-2 gap-2">
          {v.url ? <a className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" href={v.url} target="_blank" rel="noopener noreferrer">{v.lang.toUpperCase()} <ExternalLink className="w-3 h-3"/></a> : <strong>{v.lang.toUpperCase()}</strong>}
          {!v.url ? <span className="text-muted-foreground">Tradução pendente · Fora do sitemap</span>
            : !v.readings.length ? <span className="text-amber-700 dark:text-amber-300">No sitemap · Aguardando leitura do Google</span>
            : <div className="space-y-2">{v.readings.map(r => <div key={r.sitemap} className="grid gap-1 md:grid-cols-3">
              <span className="text-emerald-700 dark:text-emerald-400">Entregue <small className="block">{r.sitemap}</small></span>
              <span><small className="block text-muted-foreground">Primeira entrega</small>{date(r.first)}</span>
              <span><small className="block text-muted-foreground">Última entrega</small>{date(r.last)}</span>
            </div>)}</div>}
        </div>)}
      </article>)}
    </>}
  </section>;
}
