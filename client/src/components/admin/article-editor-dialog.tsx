import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DiscoverChecklist } from "./discover-checklist";
import { RichEditor } from "./rich-editor";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ExternalLink, Sparkles, Loader2, Check } from "lucide-react";

const articleFormSchema = z.object({
  title: z.string().min(1, "Título é obrigatório"),
  slug: z.string().optional(),
  description: z.string().min(1, "Lead / descrição é obrigatória"),
  content: z.string().optional(),
  imageUrl: z.string().url("URL inválida").optional().or(z.literal("")),
  category: z.enum([
    "cidade",
    "geral",
    "esportes",
    "cultura",
    "shows",
    "gastronomia",
    "internacional",
    "vida-noturna",
  ]),
  author: z.string().optional(),
  source: z.string().optional(),
  url: z.string().optional(),
  tagsText: z.string().optional(),
  isDraft: z.boolean().optional(),
});

export type ArticleFormValues = z.infer<typeof articleFormSchema>;

export interface AdminArticleItem {
  photoMotion?: import("@shared/schema").PhotoMotion;
  id: string;
  title: string;
  slug?: string;
  description: string;
  content?: string;
  imageUrl?: string;
  category: string;
  source: string;
  publishedAt: string;
  url?: string;
  author?: string;
  tags?: string[];
  isDraft?: boolean;
  isManual?: boolean;
  views?: number;
  editorialVideoUrl?: string | null;
  editorialVideoProvider?: string | null;
  editorialMediaReason?: string | null;
}

interface ReviewResponse {
  title: string;
  titleOptions: string[];
  description: string;
  content: string;
  tags: string[];
  qualityScore: number;
  reviewNotes: string[];
  wordCount: number;
  providerUsed: string;
}

function toSlug(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

interface ArticleEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingArticle: AdminArticleItem | null;
  initialValues?: Partial<ArticleFormValues> | null;
  defaultAuthor: string;
  isSaving: boolean;
  onSave: (payload: Omit<ArticleFormValues, "tagsText"> & { tags: string[] }) => void;
  aiAvailable: boolean;
}

export function ArticleEditorDialog({
  open,
  onOpenChange,
  editingArticle,
  initialValues,
  defaultAuthor,
  isSaving,
  onSave,
  aiAvailable,
}: ArticleEditorDialogProps) {
  const { toast } = useToast();
  const [slugTouched, setSlugTouched] = useState(false);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewResult, setReviewResult] = useState<ReviewResponse | null>(null);

  const form = useForm<ArticleFormValues>({
    resolver: zodResolver(articleFormSchema),
    defaultValues: {
      title: "",
      slug: "",
      description: "",
      content: "",
      imageUrl: "",
      category: "cidade",
      author: defaultAuthor,
      source: "Olá Carioca",
      url: "",
      tagsText: "",
      isDraft: false,
    },
  });

  useEffect(() => {
    if (!open) return;
    setImgDimensions(null);
    setReviewResult(null);

    if (editingArticle) {
      setSlugTouched(Boolean(editingArticle.slug));
      form.reset({
        title: editingArticle.title,
        slug: editingArticle.slug || toSlug(editingArticle.title),
        description: editingArticle.description,
        content: editingArticle.content || "",
        imageUrl: editingArticle.imageUrl || "",
        category: editingArticle.category as ArticleFormValues["category"],
        author: editingArticle.author || defaultAuthor,
        source: editingArticle.source || "Olá Carioca",
        url: editingArticle.url || "",
        tagsText: (editingArticle.tags || []).join(", "),
        isDraft: editingArticle.isDraft || false,
      });
    } else if (initialValues) {
      setSlugTouched(Boolean(initialValues.slug));
      form.reset({
        title: initialValues.title || "",
        slug: initialValues.slug || toSlug(initialValues.title || ""),
        description: initialValues.description || "",
        content: initialValues.content || "",
        imageUrl: initialValues.imageUrl || "",
        category: (initialValues.category as ArticleFormValues["category"]) || "cidade",
        author: initialValues.author || defaultAuthor,
        source: initialValues.source || "Olá Carioca",
        url: initialValues.url || "",
        tagsText: initialValues.tagsText || "",
        isDraft: initialValues.isDraft ?? true,
      });
    } else {
      setSlugTouched(false);
      form.reset({
        title: "",
        slug: "",
        description: "",
        content: "",
        imageUrl: "",
        category: "cidade",
        author: defaultAuthor,
        source: "Olá Carioca",
        url: "",
        tagsText: "",
        isDraft: false,
      });
    }
  }, [open, editingArticle, initialValues, defaultAuthor, form]);

  const title = form.watch("title") || "";
  const slug = form.watch("slug") || "";
  const description = form.watch("description") || "";
  const content = form.watch("content") || "";
  const imageUrl = form.watch("imageUrl") || "";
  const category = form.watch("category") || "geral";
  const tagsText = form.watch("tagsText") || "";
  const parsedTags = tagsText
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  useEffect(() => {
    if (!slugTouched && !editingArticle && title) {
      form.setValue("slug", toSlug(title));
    }
  }, [title, slugTouched, editingArticle, form]);

  useEffect(() => {
    setImgDimensions(null);
  }, [imageUrl]);

  const handleReviewWithAI = async () => {
    if (!title.trim() || !content.trim()) {
      toast({
        title: "Preencha título e conteúdo",
        description: "O Editor Chefe precisa de um texto para revisar.",
        variant: "destructive",
      });
      return;
    }
    setIsReviewing(true);
    setReviewResult(null);
    try {
      const res = await apiRequest("POST", "/api/admin/ai/review", {
        title,
        description,
        content,
        category,
      });
      const data = (await res.json()) as ReviewResponse;
      setReviewResult(data);
    } catch (err: any) {
      toast({
        title: "Erro na revisão IA",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setIsReviewing(false);
    }
  };

  const applyReview = () => {
    if (!reviewResult) return;
    form.setValue("title", reviewResult.title);
    form.setValue("description", reviewResult.description);
    form.setValue("content", reviewResult.content);
    if (reviewResult.tags.length > 0) {
      form.setValue("tagsText", reviewResult.tags.join(", "));
    }
    toast({ title: "Revisão aplicada", description: "Texto, lead e tags atualizados no editor." });
  };

  const handleSubmit = (values: ArticleFormValues) => {
    const { tagsText: rawTags, ...rest } = values;
    const tags = (rawTags || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    onSave({ ...rest, tags });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-xl font-serif" data-testid="text-dialog-title">
              {editingArticle ? "Editar Matéria" : "Nova Matéria Editorial"}
            </DialogTitle>
            <div className="flex items-center gap-2">
              <Badge
                variant={form.watch("isDraft") ? "outline" : "default"}
                className={
                  form.watch("isDraft")
                    ? ""
                    : "bg-green-500/20 text-green-700 dark:text-green-300"
                }
              >
                {form.watch("isDraft") ? "Rascunho" : "Publicado"}
              </Badge>
              {editingArticle && (
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/noticia/${encodeURIComponent(editingArticle.slug || editingArticle.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                    Abrir no site
                  </a>
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          {/* Left column: Editor form */}
          <div className="lg:col-span-7">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>Título (ideal 50–85 chars)</FormLabel>
                        <span className="text-xs text-muted-foreground tabular-nums">{title.length} chars</span>
                      </div>
                      <FormControl>
                        <Input {...field} placeholder="Título factual e direto para Discover" data-testid="input-title" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="slug"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Slug (URL limpa)</FormLabel>
                      <FormControl>
                        <div className="flex items-center rounded-md border bg-muted/30 overflow-hidden">
                          <span className="px-2.5 text-xs text-muted-foreground whitespace-nowrap border-r">
                            /noticia/
                          </span>
                          <Input
                            {...field}
                            onChange={(e) => {
                              setSlugTouched(true);
                              field.onChange(e.target.value);
                            }}
                            placeholder="titulo-da-materia"
                            className="border-0 bg-transparent focus-visible:ring-0 text-xs font-mono"
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>Lead / Meta Description (ideal 100–165 chars)</FormLabel>
                        <span className="text-xs text-muted-foreground tabular-nums">{description.length} chars</span>
                      </div>
                      <FormControl>
                        <Textarea
                          {...field}
                          placeholder="Resumo direto respondendo o essencial para o leitor carioca"
                          rows={2}
                          data-testid="input-description"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="content"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between gap-2">
                        <FormLabel>Corpo da Matéria (HTML semântico)</FormLabel>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-700 dark:text-purple-300"
                          onClick={handleReviewWithAI}
                          disabled={isReviewing || !aiAvailable}
                          title={!aiAvailable ? "Configure ANTHROPIC_API_KEY ou GEMINI_API_KEY no .env" : ""}
                        >
                          {isReviewing ? (
                            <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 mr-1" />
                          )}
                          Revisar com Editor Chefe (IA)
                        </Button>
                      </div>
                      <FormControl>
                        <RichEditor value={field.value || ""} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Inline AI review panel */}
                {reviewResult && (
                  <div className="rounded-lg border border-purple-300 dark:border-purple-700 bg-purple-50/50 dark:bg-purple-950/20 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-purple-600" />
                        <span className="text-sm font-semibold">Parecer do Editor Chefe</span>
                        <Badge className="bg-purple-600 text-white">
                          Nota {reviewResult.qualityScore}/10
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground capitalize">
                        via {reviewResult.providerUsed === "anthropic" ? "Claude" : "Gemini"} · {reviewResult.wordCount} palavras
                      </span>
                    </div>

                    {reviewResult.titleOptions.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Clique em uma opção de título para aplicar:</p>
                        {reviewResult.titleOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => form.setValue("title", opt)}
                            className={`w-full text-left text-xs rounded border px-2.5 py-1.5 transition-colors flex items-center justify-between gap-2 ${
                              title === opt
                                ? "border-purple-500 bg-purple-100/70 dark:bg-purple-900/40 font-medium"
                                : "bg-background hover:bg-muted"
                            }`}
                          >
                            <span>{opt}</span>
                            {title === opt && <Check className="h-3.5 w-3.5 text-purple-600 shrink-0" />}
                          </button>
                        ))}
                      </div>
                    )}

                    {reviewResult.reviewNotes.length > 0 && (
                      <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-1">
                        {reviewResult.reviewNotes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    )}

                    <div className="flex gap-2">
                      <Button type="button" size="sm" onClick={applyReview} className="bg-purple-600 hover:bg-purple-700 text-white">
                        Aplicar texto revisado
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setReviewResult(null)}>
                        Fechar
                      </Button>
                    </div>
                  </div>
                )}

                <FormField
                  control={form.control}
                  name="imageUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL da Imagem de Capa (mín. 1200×675 px)</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="https://..." data-testid="input-imageurl" />
                      </FormControl>
                      {imageUrl && (
                        <img
                          src={imageUrl}
                          alt="Verificação de capa"
                          className="hidden"
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            setImgDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                          }}
                        />
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Editoria / Categoria</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-category">
                              <SelectValue placeholder="Selecione" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="cidade">Cidade</SelectItem>
                            <SelectItem value="geral">Geral</SelectItem>
                            <SelectItem value="esportes">Esportes</SelectItem>
                            <SelectItem value="cultura">Cultura</SelectItem>
                            <SelectItem value="shows">Shows</SelectItem>
                            <SelectItem value="gastronomia">Gastronomia</SelectItem>
                            <SelectItem value="internacional">Internacional</SelectItem>
                            <SelectItem value="vida-noturna">Vida Noturna</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="author"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Autor / Assinatura</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Redação Olá Carioca" data-testid="input-author" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="tagsText"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tags (separadas por vírgula)</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="copacabana, transito-rj, cet-rio" />
                        </FormControl>
                        {parsedTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {parsedTags.map((t) => (
                              <span key={t} className="text-[11px] bg-muted px-2 py-0.5 rounded-full">
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="source"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Fonte</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Olá Carioca" data-testid="input-source" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-3 border-t">
                  <Button
                    type="submit"
                    onClick={() => form.setValue("isDraft", false)}
                    disabled={isSaving}
                    className="bg-green-600 hover:bg-green-700 text-white"
                    data-testid="button-publish"
                  >
                    {editingArticle ? "Atualizar e Publicar" : "Publicar Agora"}
                  </Button>
                  <Button
                    type="submit"
                    variant="outline"
                    onClick={() => form.setValue("isDraft", true)}
                    disabled={isSaving}
                    data-testid="button-save-draft"
                  >
                    Salvar como Rascunho
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => onOpenChange(false)}
                    data-testid="button-cancel"
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            </Form>
          </div>

          {/* Right column: Discover checklist & live mobile preview */}
          <div className="lg:col-span-5">
            <DiscoverChecklist
              title={title}
              slug={slug}
              description={description}
              content={content}
              imageUrl={imageUrl}
              category={category}
              tags={parsedTags}
              imageDimensions={imgDimensions}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
