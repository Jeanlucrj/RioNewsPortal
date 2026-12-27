import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Item = { id: string; title: string; published: string; versions: {
  lang: string; url: string; first: string | null; last: string | null; maps?: string;
}[] };
const format = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
});
const date = (s: string) => format.format(new Date(s));

export function GoogleDeliveries() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const { data, isError, isFetching, refetch } = useQuery<Item[]>({
    queryKey: ["/api/admin/seo/google-deliveries"], staleTime: 0, refetchInterval: 60000,
  });
  const urls = data?.flatMap(a => a.versions) || [];
  const sent = urls.filter(v => v.last).length;
  const items = (data || []).filter(a => a.title.toLowerCase().includes(search.trim().toLowerCase()))
    .map(a => ({ ...a, versions: a.versions.filter(v => filter === "all" || Boolean(v.last) === (filter === "sent")) }))
    .filter(a => a.versions.length);
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <h2 className="text-lg font-semibold">Entregas ao Google</h2>
      <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
        <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Atualizar
      </Button>
    </div>
    <p className="text-sm text-muted-foreground">Horário de Brasília. Registramos quando o Googlebot verificado recebe um sitemap com a notícia. A entrega não confirma indexação. Leituras anteriores à ativação do histórico podem ficar sem registro.</p>
    {isError || (!data && !isFetching) ? <p role="alert">Não foi possível carregar o histórico. Tente atualizar.</p> :
    !data ? <p>Carregando entregas…</p> : <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[["Matérias da redação", data.length], ["URLs no sitemap", urls.length], ["URLs entregues", sent], ["Sem registro", urls.length - sent]].map(([key, n]) =>
          <div key={key} className="rounded-lg border bg-card p-3"><div className="text-sm text-muted-foreground">{key}</div><strong className="text-xl">{n}</strong></div>)}
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <Input aria-label="Buscar por título" placeholder="Buscar por título…" value={search} onChange={e => setSearch(e.target.value)} />
        <select className="rounded-md border bg-background px-3 h-10 text-sm" aria-label="Filtrar entregas" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Todas as URLs</option><option value="sent">Entregues</option><option value="pending">Sem registro</option>
        </select>
      </div>
      {!items.length && <p>Nenhuma matéria encontrada.</p>}
      {items.map(a => <article key={a.id} className="rounded-lg border bg-card p-4 space-y-2 text-sm">
        <h3 className="font-semibold break-words">{a.title}</h3>
        <div className="text-muted-foreground">Publicada em {date(a.published)}</div>
        {a.versions.map(v => <div key={v.lang} className="grid grid-cols-2 lg:grid-cols-[80px_1fr_1fr_1fr_1fr] items-center border-t pt-2 gap-2">
          <a className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" href={v.url} target="_blank" rel="noopener noreferrer">{v.lang.toUpperCase()} <ExternalLink className="w-3 h-3"/></a>
          {v.last && v.first ? <>
            <span className="text-emerald-600 dark:text-emerald-400">Entregue</span>
            <span><small className="block text-muted-foreground">Primeira entrega</small>{date(v.first)}</span>
            <span><small className="block text-muted-foreground">Última entrega</small>{date(v.last)}</span>
            <span className="text-xs break-all text-muted-foreground col-span-2 lg:col-span-1">{v.maps}</span>
          </> : <span className="text-muted-foreground">Sem registro</span>}
        </div>)}
      </article>)}
    </>}
  </section>;
}
