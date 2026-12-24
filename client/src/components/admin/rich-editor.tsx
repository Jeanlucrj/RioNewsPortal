import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { sanitizeHtml } from "@/lib/sanitize";
import { Textarea } from "@/components/ui/textarea";
import {
  Bold,
  Italic,
  Heading2,
  Heading3,
  List,
  Quote,
  Link2,
  Pilcrow,
  Info,
  Eye,
  Code2,
} from "lucide-react";

interface RichEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

function splitParagraphs(html: string): string[] {
  const parts = html.split(/(?<=<\/p>)/i).map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts : html ? [html] : [];
}

export function RichEditor({ value, onChange, placeholder }: RichEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");

  const applySnippet = (before: string, after: string, fallback = "texto") => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${before}${fallback}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || fallback;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + before.length + selected.length;
      el.setSelectionRange(start + before.length, cursor);
    });
  };

  const insertServiceBlock = () => {
    const block = `\n<h2>O que muda para o carioca</h2>\n<ul>\n  <li><strong>Local/Bairros:</strong> informe as regiões afetadas</li>\n  <li><strong>Data/Horário:</strong> informe início e previsão</li>\n  <li><strong>Fonte oficial:</strong> órgão responsável</li>\n</ul>\n`;
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${block}`);
      return;
    }
    const pos = el.selectionEnd;
    onChange(`${value.slice(0, pos)}${block}${value.slice(pos)}`);
  };

  const insertLink = () => {
    const url = window.prompt("URL do link:", "https://");
    if (!url || !url.startsWith("http")) return;
    applySnippet(`<a href="${url}" target="_blank" rel="noopener noreferrer">`, "</a>", "saiba mais");
  };

  const plain = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const wordCount = plain ? plain.split(" ").length : 0;
  const pCount = (value.match(/<p\b[^>]*>/gi) || []).length;
  const h2Count = (value.match(/<h2\b[^>]*>/gi) || []).length;
  const readMin = Math.max(1, Math.round(wordCount / 200));
  const previewChunks = splitParagraphs(value);

  return (
    <div className="rounded-md border bg-background overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Subtítulo H2" onClick={() => applySnippet("\n<h2>", "</h2>\n", "Subtítulo")}>
            <Heading2 className="h-3.5 w-3.5 mr-1" /> H2
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Subtítulo H3" onClick={() => applySnippet("\n<h3>", "</h3>\n", "Seção")}>
            <Heading3 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Parágrafo" onClick={() => applySnippet("<p>", "</p>\n", "Novo parágrafo.")}>
            <Pilcrow className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Negrito" onClick={() => applySnippet("<strong>", "</strong>", "destaque")}>
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Itálico" onClick={() => applySnippet("<em>", "</em>", "ênfase")}>
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Lista" onClick={() => applySnippet("\n<ul>\n  <li>", "</li>\n</ul>\n", "Item da lista")}>
            <List className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Citação" onClick={() => applySnippet("\n<blockquote><p>", "</p></blockquote>\n", "Citação")}>
            <Quote className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" title="Link" onClick={insertLink}>
            <Link2 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" title="Inserir bloco prático RJ" onClick={insertServiceBlock}>
            <Info className="h-3.5 w-3.5 mr-1" /> Serviço RJ
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={mode === "write" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setMode("write")}
          >
            <Code2 className="h-3.5 w-3.5 mr-1" /> Escrever
          </Button>
          <Button
            type="button"
            variant={mode === "preview" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setMode("preview")}
          >
            <Eye className="h-3.5 w-3.5 mr-1" /> Prévia
          </Button>
        </div>
      </div>

      {/* Body */}
      {mode === "write" ? (
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder || "<p>Escreva o lead direto no primeiro parágrafo...</p>"}
          rows={14}
          className="border-0 rounded-none font-mono text-xs leading-relaxed focus-visible:ring-0 resize-y min-h-[280px]"
          data-testid="input-content"
        />
      ) : (
        <div className="p-4 min-h-[280px] max-h-[420px] overflow-y-auto prose prose-sm dark:prose-invert max-w-none">
          {previewChunks.length === 0 ? (
            <p className="text-muted-foreground italic">Nenhum conteúdo para pré-visualizar.</p>
          ) : (
            previewChunks.map((chunk, idx) => (
              <div key={idx}>
                <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(chunk) }} />
                {idx === 1 && previewChunks.length >= 3 && (
                  <div className="my-3 rounded border border-dashed border-amber-500/50 bg-amber-500/5 px-3 py-2 text-center text-[11px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    Espaço AdSense In-Article #1 (mobile)
                  </div>
                )}
                {idx === 4 && previewChunks.length >= 6 && (
                  <div className="my-3 rounded border border-dashed border-amber-500/50 bg-amber-500/5 px-3 py-2 text-center text-[11px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    Espaço AdSense In-Article #2 (mobile)
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-3">
          <span><strong>{wordCount}</strong> palavras</span>
          <span><strong>{pCount}</strong> parágrafos</span>
          <span><strong>{h2Count}</strong> subtítulos H2</span>
        </div>
        <span>Leitura estimada: ~{readMin} min</span>
      </div>
    </div>
  );
}
