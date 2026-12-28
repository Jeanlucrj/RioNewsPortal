import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, RefreshCw } from "lucide-react";
import { articleHref } from "@shared/article-languages";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import type { AdminArticleItem } from "./article-editor-dialog";

const sender = "social@olacarioca.com.br";
const date = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});

function CopyButton({ text, label }: { text: string; label: string }) {
  const { toast } = useToast();
  return (
    <Button type="button" size="sm" disabled={!text.trim()} onClick={async () => {
      try {
        await navigator.clipboard.writeText(text);
        toast({ title: "Copiado para a área de transferência" });
      } catch {
        window.prompt("Selecione o texto e copie manualmente", text);
      }
    }}>
      <Copy className="mr-2 h-4 w-4" />{label}
    </Button>
  );
}

type Subscriber = { email: string; subscribedAt: string };

export function NewsletterSubscribers() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const url = "/api/admin/newsletter/subscribers";
  const { data = [], isPending, isError, isFetching, refetch } = useQuery<Subscriber[]>({
    queryKey: [url], queryFn: async () => (await apiRequest("GET", url)).json(),
    staleTime: 0, gcTime: 0,
  });
  const filtered = data.filter(s => s.email.toLowerCase().includes(search.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * 50, current * 50 + 50);
  const emails = [...new Set(rows.map(s => s.email.trim().toLowerCase())
    .filter(email => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)))];
  return (
    <Card className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Inscritos na newsletter{!isPending && !isError && ` (${data.length})`}</h2>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
          <RefreshCw className="mr-2 h-4 w-4" />Atualizar
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Cole os e-mails em <strong>Cco</strong> para que cada pessoa veja apenas o próprio endereço. A cópia inclui até 50 endereços por página.</p>
      <div className="flex flex-wrap gap-3 justify-between">
        <Input type="search" className="max-w-sm" placeholder="Buscar por e-mail" aria-label="Buscar por e-mail" value={search}
          onChange={e => { setSearch(e.target.value); setPage(0); }} />
        <CopyButton text={isError || isFetching ? "" : emails.join(", ")} label={`Copiar para Cco (${emails.length})`} />
      </div>
      {isPending ? <p>Carregando inscritos…</p> : isError ? <p role="alert">Não foi possível carregar os inscritos. Tente atualizar.</p>
        : !rows.length ? <p>{data.length ? "Nenhum e-mail encontrado." : "Ainda não há inscritos. Os cadastros do rodapé aparecerão aqui."}</p>
        : <ul className="divide-y">{rows.map(s => (
          <li key={s.email} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="break-all select-all">{s.email}</span>
            <span className="text-muted-foreground">Inscrição em {date.format(new Date(s.subscribedAt))} (Brasília)</span>
          </li>
        ))}</ul>}
      {pages > 1 && <div className="flex items-center justify-center gap-3">
        <Button variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>Anterior</Button>
        {current + 1} / {pages}
        <Button variant="outline" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Próxima</Button>
      </div>}
    </Card>
  );
}

export function NewsletterNews({ articles }: { articles: AdminArticleItem[] }) {
  const news = useMemo(() => articles.filter(a => a.isManual && !a.isDraft && Date.parse(a.publishedAt) <= Date.now())
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)), [articles]);
  const [ids, setIds] = useState(() => news.slice(0, 5).map(a => a.id));
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("Olá Carioca | Destaques do Rio de Janeiro");
  const selected = news.filter(a => ids.includes(a.id));
  const body = selected.length ? [
    "Olá! Confira os destaques da Redação do Olá Carioca.",
    ...selected.map(a => [
      a.title, a.description?.trim(),
      "Leia a notícia completa em https://olacarioca.com.br" + articleHref(a.slug || a.id, "pt"),
    ].filter(Boolean).join("\n")),
    "Redação Olá Carioca\n" + sender,
    "Você recebeu esta mensagem porque se inscreveu na nossa newsletter. Para sair da lista, responda com a palavra SAIR.",
  ].join("\n\n") : "";
  const visible = news.filter(a => a.title.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="grid gap-4 lg:grid-cols-5">
    <Card className="min-w-0 space-y-3 p-4 lg:col-span-2">
      <h2 className="font-semibold text-lg">Notícias da Redação</h2>
      <Input type="search" value={search} placeholder="Buscar notícia" aria-label="Buscar notícia" onChange={e => setSearch(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setIds(news.slice(0, 5).map(a => a.id))}>5 mais recentes</Button>
        <Button size="sm" variant="ghost" onClick={() => setIds([])}>Limpar seleção</Button>
      </div>
      <div className="max-h-[55vh] overflow-y-auto divide-y">
        {!visible.length && <p className="text-sm">Nenhuma notícia encontrada.</p>}
        {visible.map(a => <label key={a.id} className="flex cursor-pointer gap-3 py-3 pr-2 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={ids.includes(a.id)}
            onChange={e => setIds(e.target.checked ? [...ids, a.id] : ids.filter(id => id !== a.id))} />
          <span className="break-words min-w-0">{a.title}<span className="block text-xs mt-1 text-muted-foreground">{date.format(new Date(a.publishedAt))} · {a.category}</span></span>
        </label>)}
      </div>
    </Card>
    <Card className="min-w-0 space-y-4 p-4 lg:col-span-3">
      <h2 className="text-lg font-semibold">Envio manual</h2>
      <p className="text-sm text-muted-foreground">No webmail de <strong className="break-all">{sender}</strong>, crie uma mensagem e cole em Cco os e-mails da aba Inscritos. Depois cole o assunto e o texto abaixo.</p>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label htmlFor="newsletter-subject" className="font-medium">Assunto</label>
        <CopyButton text={subject} label="Copiar assunto" />
      </div>
      <Input id="newsletter-subject" value={subject} onChange={e => setSubject(e.target.value)} />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label htmlFor="newsletter-message" className="font-medium">Mensagem ({selected.length})</label>
        <CopyButton text={body} label="Copiar mensagem" />
      </div>
      <Textarea id="newsletter-message" readOnly className="min-h-80 text-sm leading-relaxed" value={body} placeholder="Selecione as notícias para montar a mensagem." />
    </Card>
  </div>;
}
