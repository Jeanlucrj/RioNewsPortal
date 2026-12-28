import { useMemo, useState } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { Copy, RefreshCw } from "lucide-react";
import { ALL_LANGS, LANG_META, articleHref, type SupportedLang } from "@shared/article-languages";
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

type Edition = { lang: SupportedLang; onLang: (lang: SupportedLang) => void };
const copy: Record<SupportedLang, [string, string, string, string, string]> = {
  pt: ["Destaques do Rio de Janeiro", "Olá! Confira os destaques da Redação do Olá Carioca.", "Leia na íntegra", "Redação Olá Carioca", "Para sair da newsletter, responda com SAIR."],
  en: ["Rio de Janeiro highlights", "Hello! Here are the latest stories from Olá Carioca.", "Read the full story", "Olá Carioca newsroom", "To unsubscribe, reply with UNSUBSCRIBE."],
  es: ["Lo más destacado de Río de Janeiro", "¡Hola! Estas son las noticias destacadas de Olá Carioca.", "Leer la noticia completa", "Redacción de Olá Carioca", "Para dejar de recibir el boletín, responde con BAJA."],
  it: ["Notizie da Rio de Janeiro", "Ciao! Ecco le principali notizie di Olá Carioca.", "Leggi l’articolo completo", "Redazione di Olá Carioca", "Per annullare l’iscrizione, rispondi con CANCELLA."],
  fr: ["L’essentiel de Rio de Janeiro", "Bonjour ! Voici les actualités sélectionnées par Olá Carioca.", "Lire l’article", "La rédaction d’Olá Carioca", "Pour vous désabonner, répondez STOP."],
  ru: ["Главные новости Рио-де-Жанейро", "Здравствуйте! Читайте главные новости от Olá Carioca.", "Читать полностью", "Редакция Olá Carioca", "Чтобы отписаться от рассылки, ответьте СТОП."],
  zh: ["里约热内卢新闻精选", "您好！以下是 Olá Carioca 为您精选的新闻。", "阅读全文", "Olá Carioca 编辑部", "如需取消订阅，请回复“退订”。"],
  hi: ["रियो डी जेनेरो की प्रमुख खबरें", "नमस्कार! पढ़िए Olá Carioca की चुनिंदा खबरें।", "पूरी खबर पढ़ें", "Olá Carioca संपादकीय टीम", "न्यूज़लेटर बंद करने के लिए जवाब में STOP लिखें।"],
};

function EditionPicker({ lang, onLang, subscribers }: Edition & { subscribers?: Subscriber[] }) {
  return <label className="flex flex-wrap items-center gap-2 text-sm font-medium">Idioma da edição
    <select className="rounded-md border bg-background p-2" value={lang} onChange={e => onLang(e.target.value as SupportedLang)}>
      {ALL_LANGS.map(code => <option key={code} value={code}>{LANG_META[code].nativeName}
        {subscribers && ` (${subscribers.filter(s => s.lang === code).length})`}</option>)}
    </select>
  </label>;
}

type Subscriber = { lang: SupportedLang; email: string; subscribedAt: string };

export function NewsletterSubscribers({ lang, onLang }: Edition) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const url = "/api/admin/newsletter/subscribers";
  const { data = [], isPending, isError, isFetching, refetch } = useQuery<Subscriber[]>({
    queryKey: [url], queryFn: async () => (await apiRequest("GET", url)).json(),
    staleTime: 0, gcTime: 0,
  });
  const filtered = data.filter(s => s.lang === lang && s.email.toLowerCase().includes(search.trim().toLowerCase()));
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
      <EditionPicker lang={lang} onLang={value => { setPage(0); onLang(value); }} subscribers={data} />
      <p className="text-sm text-muted-foreground">Cole os e-mails em <strong>Cco</strong> para que cada pessoa veja apenas o próprio endereço. A cópia inclui até 50 endereços por página.</p>
      <div className="flex flex-wrap gap-3 justify-between">
        <Input type="search" className="max-w-sm" placeholder="Buscar por e-mail" aria-label="Buscar por e-mail" value={search}
          onChange={e => { setSearch(e.target.value); setPage(0); }} />
        <CopyButton text={isError || isFetching ? "" : emails.join(", ")} label={`Copiar para Cco (${emails.length})`} />
      </div>
      {isPending ? <p>Carregando inscritos…</p> : isError ? <p role="alert">Não foi possível carregar os inscritos. Tente atualizar.</p>
        : !rows.length ? <p>{data.length ? "Nenhum e-mail encontrado neste idioma." : "Ainda não há inscritos. Os cadastros do rodapé aparecerão aqui."}</p>
        : <ul className="divide-y">{rows.map(s => (
          <li key={s.email} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="break-all select-all">{s.email} <small className="text-muted-foreground">{LANG_META[s.lang].short}</small></span>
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

export function NewsletterNews({ articles, lang, onLang, active }: Edition & { articles: AdminArticleItem[]; active: boolean }) {
  const news = useMemo(() => articles.filter(a => a.isManual && !a.isDraft && Date.parse(a.publishedAt) <= Date.now())
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)), [articles]);
  const [ids, setIds] = useState(() => news.slice(0, 5).map(a => a.id));
  const [search, setSearch] = useState("");
  const [subjects, setSubjects] = useState<Partial<Record<SupportedLang, string>>>({});
  const [headline, intro, read, signature, leave] = copy[lang];
  const subject = subjects[lang] ?? "Olá Carioca | " + headline;
  const selected = news.filter(a => ids.includes(a.id));
  const translations = useQueries({ queries: selected.map(a => ({
    queryKey: ["newsletter-edition", a.id, lang, a.title, a.description],
    enabled: active && lang !== "pt",
    staleTime: 600000,
    queryFn: async (): Promise<{ title: string; description: string }> => {
      const r = await apiRequest("GET", "/api/news/" + encodeURIComponent(a.id) + "?lang=" + lang);
      const item = await r.json();
      if (item.id !== a.id || item.translationPending || !item.title || !item.description) throw new Error("Tradução pendente");
      return { title: item.title, description: item.description };
    },
  })) });
  const pending = lang !== "pt" && translations.some(t => !t.data);
  const failed = lang !== "pt" && translations.some(t => t.isError);
  const body = selected.length && !pending ? [
    intro,
    ...selected.map((a, i) => {
      const translated = lang === "pt" ? a : translations[i].data!;
      return [translated.title, translated.description?.trim(),
        read + " → https://olacarioca.com.br" + articleHref(a.slug || a.id, lang),
      ].filter(Boolean).join("\n");
    }),
    signature + "\n" + sender, leave,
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
      <EditionPicker lang={lang} onLang={onLang} />
      <p className="text-sm text-muted-foreground">No webmail de <strong className="break-all">{sender}</strong>, crie uma mensagem e cole em Cco os e-mails da aba Inscritos. Depois cole o assunto e o texto abaixo.</p>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label htmlFor="newsletter-subject" className="font-medium">Assunto</label>
        <CopyButton text={subject} label="Copiar assunto" />
      </div>
      <Input id="newsletter-subject" value={subject} onChange={e => setSubjects({ ...subjects, [lang]: e.target.value })} />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label htmlFor="newsletter-message" className="font-medium">Mensagem ({selected.length})</label>
        <CopyButton text={body} label="Copiar mensagem" />
      </div>
      {pending && (failed ? <div role="alert" className="space-y-2 text-sm">
        <p>Tradução indisponível. Desmarque as matérias abaixo ou tente novamente.</p>
        {selected.map((a, i) => translations[i].isError && <p key={a.id}>{a.title}</p>)}
        <Button size="sm" variant="outline" onClick={() => translations.filter(t => t.isError).forEach(t => t.refetch())}>Tentar novamente</Button>
      </div> : <p role="status">Preparando a edição em {LANG_META[lang].nativeName}…</p>)}
      <Textarea id="newsletter-message" readOnly className="min-h-80 text-sm leading-relaxed" value={body} placeholder={pending ? "" : "Selecione as notícias para montar a mensagem."} />
    </Card>
  </div>;
}
