import { sanitizeHtml } from "@/lib/sanitize";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GoogleDeliveries } from "@/components/google-deliveries";
import { PublicationHistory } from "@/components/admin/publication-history";
import { History } from "lucide-react";
import { NewsletterSubscribers, NewsletterNews } from "@/components/admin/newsletter";
import type { SupportedLang } from "@shared/article-languages";
import { Mail } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo } from "@/components/brand-logo";
import {
  ArticleEditorDialog,
  type AdminArticleItem,
  type ArticleFormValues,
} from "@/components/admin/article-editor-dialog";
import {
  Plus,
  Edit,
  Trash2,
  Eye,
  EyeOff,
  LogOut,
  Sparkles,
  Loader2,
  ExternalLink,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  Send,
  Newspaper,
  Radar,
  BarChart3,
  Activity,
  FileEdit,
  Users,
  Check,
  Database,
  Trash,
  Film,
  Image as ImageIcon,
} from "lucide-react";
import { useLocation } from "wouter";

interface GeneratedArticle {
  title: string;
  titleOptions: string[];
  description: string;
  content: string;
  category: string;
  tags: string[];
  sources: string[];
  sourceUrls: string[];
  imageUrl?: string;
  qualityScore: number;
  reviewNotes: string[];
  wordCount: number;
  providerUsed: "anthropic" | "gemini" | "groq";
}

interface AdminStats {
  originalsPublished: number;
  draftsCount: number;
  discoverReadyCount: number;
  rssCount: number;
  eventsCount: number;
  subscribersCount: number;
  totalViews: number;
  byCategory: Array<{ category: string; originals: number; rss: number; views: number }>;
  aiProviders: {
    anthropic: boolean;
    gemini: boolean;
    groq: boolean;
    defaultProvider: "anthropic" | "gemini" | "groq" | null;
  };
  dailyPlan?: {
    quota: number;
    publishedToday: number;
    remaining: number;
    todayArticles: Array<{
      id: string;
      title: string;
      slug: string | null;
      category: string;
      publishedAt: string;
      isFrontPage: boolean;
    }>;
    mostReadRanking: Array<{
      category: string;
      views: number;
      originalsCount: number;
      lastOriginalAt: string | null;
      publishedToday: boolean;
    }>;
    nextSlot: {
      slotNumber: number;
      role: string;
      roleLabel: string;
      urgentTitle?: string;
      category: string;
      focus?: string;
    } | null;
  };
}

const CATEGORIES = [
  { value: "cidade", label: "Cidade" },
  { value: "regiao-metropolitana", label: "Grande Rio" },
  { value: "geral", label: "Geral" },
  { value: "esportes", label: "Esportes" },
  { value: "cultura", label: "Cultura" },
  { value: "shows", label: "Shows" },
  { value: "gastronomia", label: "Gastronomia" },
  { value: "internacional", label: "Internacional" },
  { value: "vida-noturna", label: "Vida Noturna" },
];

const CATEGORY_COLORS: Record<string, string> = {
  cidade: "bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30",
  "regiao-metropolitana": "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  geral: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
  esportes: "bg-green-500/15 text-green-700 dark:text-green-300 border-green-500/30",
  cultura: "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30",
  shows: "bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/30",
  gastronomia: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
  internacional: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  "vida-noturna": "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
};

const LOCAL_GUIDE_VIDEOS: Record<string, string> = {
  "o-que-fazer-no-rio": "/videos/guia-rio-corcovado-v1.mp4",
  "reveillon-2027": "/videos/guia-rio-reveillon-v1.mp4",
  "carnaval-2027": "/videos/guia-rio-carnaval-v1.mp4",
  "shows-rio": "/videos/guia-rio-shows-v1.mp4",
  "eventos-culturais": "/videos/guia-rio-cultura-v1.mp4",
};

function getArticleMediaInfo(article: AdminArticleItem): {
  kind: "video" | "photo";
  providerLabel: string;
  url: string | null;
  reason: string;
} {
  const tags = Array.isArray(article.tags) ? article.tags : [];
  if (tags.includes("guia-rio")) {
    const matched = tags
      .map((t) => t.replace(/^(carnaval|reveillon)-20\d{2}$/, "$1-2027"))
      .find((t) => LOCAL_GUIDE_VIDEOS[t]);
    if (matched) {
      return {
        kind: "video",
        providerLabel: "Próprio",
        url: LOCAL_GUIDE_VIDEOS[matched],
        reason: "Vídeo fixo do guia permanente",
      };
    }
  }

  const cleanReason = (article.editorialMediaReason || "")
    .replace(/^media-v\d+:[a-f0-9]+\s*/i, "")
    .trim();

  if (article.editorialVideoUrl) {
    const rawProv = (article.editorialVideoProvider || "vídeo").toLowerCase();
    const providerLabel =
      rawProv === "pexels" ? "Pexels" : rawProv === "pixabay" ? "Pixabay" : "IA";
    return {
      kind: "video",
      providerLabel,
      url: article.editorialVideoUrl,
      reason: cleanReason || "Vídeo cinematográfico salvo no banco",
    };
  }

  return {
    kind: "photo",
    providerLabel: article.photoMotion?.provider ?? "Ken Burns",
    url: null,
    reason: cleanReason || "Foto com efeito cinematográfico (Ken Burns)",
  };
}

function isDiscoverOk(a: AdminArticleItem): boolean {
  return Boolean(a.isManual && !a.isDraft && a.content && a.content.trim().length >= 300);
}

export default function Admin() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState("redacao");
  const [edition, setEdition] = useState<SupportedLang>("pt");

  // Editor dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<AdminArticleItem | null>(null);
  const [editorInitialValues, setEditorInitialValues] = useState<Partial<ArticleFormValues> | null>(null);

  // Redação filters
  const [redacaoSearch, setRedacaoSearch] = useState("");
  const [redacaoStatus, setRedacaoStatus] = useState("todos");
  const [redacaoCat, setRedacaoCat] = useState("todas");
  const [redacaoMedia, setRedacaoMedia] = useState("todas");

  // Radar filters & selection
  const [radarSearch, setRadarSearch] = useState("");
  const [radarCat, setRadarCat] = useState("todas");
  const [radarSource, setRadarSource] = useState("todas");
  const [selectedRssIds, setSelectedRssIds] = useState<string[]>([]);

  // AI Studio state
  const [aiCategory, setAiCategory] = useState("cidade");
  const [aiTone, setAiTone] = useState("jornalistico");
  const [aiProvider, setAiProvider] = useState<"auto" | "anthropic" | "gemini" | "groq">("auto");
  const [aiFocus, setAiFocus] = useState("");
  const [aiMediaPreference, setAiMediaPreference] = useState<"auto" | "photo" | "video">("auto");
  const [generatedArticle, setGeneratedArticle] = useState<GeneratedArticle | null>(null);
  const [selectedTitle, setSelectedTitle] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  // Automatic AI Editorial Settings state
  const [draftEnabledCategories, setDraftEnabledCategories] = useState<string[]>([
    "cidade",
    "geral",
    "esportes",
    "shows",
    "gastronomia",
    "cultura",
    "vida-noturna",
    "internacional",
  ]);
  const [draftDailyMediaMode, setDraftDailyMediaMode] = useState<"auto" | "photo" | "video">("auto");
  const [draftDailyVideoQuota, setDraftDailyVideoQuota] = useState<number>(2);
  const [settingsDirty, setSettingsDirty] = useState(false);

  const [cityDays, setCityDays] = useState<1 | 7 | 30>(7);
  const { data: user } = useQuery<any>({ queryKey: ["/api/auth/me"] });
  const { data: articles = [], isLoading, isError: historyError, isFetching: fetchingNews, refetch: refreshNews } = useQuery<AdminArticleItem[]>({
    queryKey: ["/api/admin/news"],
    refetchInterval: activeTab === "historico" ? 60000 : false,
  });
  const { data: stats, isError: statsError, refetch: refetchStats } = useQuery<AdminStats>({
    queryKey: ["/api/admin/stats"],
    refetchInterval: activeTab === "historico" ? 60000 : false,
    queryFn: async () => {
      const r = await fetch("/api/admin/stats", { credentials: "include" });
      if (!r.ok) {
        if (r.status === 401) {
          queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
        }
        throw new Error(`HTTP ${r.status}`);
      }
      return r.json();
    },
    staleTime: 30_000,
    retry: 2,
  });
  const { data: editorialSettings } = useQuery<{
    enabledCategories: string[];
    dailyMediaMode: "auto" | "photo" | "video";
    dailyVideoQuota: number;
  }>({
    queryKey: ["/api/admin/editorial-settings"],
    queryFn: async () => {
      const r = await fetch("/api/admin/editorial-settings", { credentials: "include" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    enabled: activeTab === "estudio",
    staleTime: 30_000,
  });

  const { data: aiStats } = useQuery<{
    day: string;
    providerOrder: string[];
    groqCalls: number;
    cloudflareCalls: number;
    geminiCalls: number;
    groqErrors: number;
    cloudflareErrors: number;
    geminiErrors: number;
    cloudflareNeuronsToday: number;
    cloudflareNeuronsCap: number;
    cloudflareMediaReserved: number;
    cloudflareTextCap: number;
    cloudflareVisionEnabled?: boolean;
    cloudflareConfigured: boolean;
    cooldowns: Array<{ model: string; unavailableUntil: string; lastStatus: number | null }>;
    byModel?: Array<{ provider: string; model: string; purpose: string; calls: number; errors: number; neurons: number }>;
  }>({
    queryKey: ["/api/admin/ai-stats"],
    queryFn: async () => {
      const r = await fetch("/api/admin/ai-stats", { credentials: "include" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    enabled: activeTab === "estudio",
    staleTime: 30_000,
  });

  useEffect(() => {
    if (editorialSettings && !settingsDirty) {
      setDraftEnabledCategories(editorialSettings.enabledCategories);
      setDraftDailyMediaMode(editorialSettings.dailyMediaMode);
      setDraftDailyVideoQuota(editorialSettings.dailyVideoQuota);
    }
  }, [editorialSettings, settingsDirty]);

  const saveEditorialSettingsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", "/api/admin/editorial-settings", {
        enabledCategories: draftEnabledCategories,
        dailyMediaMode: draftDailyMediaMode,
        dailyVideoQuota: draftDailyVideoQuota,
      });
      return res.json();
    },
    onSuccess: (updated) => {
      setSettingsDirty(false);
      queryClient.setQueryData(["/api/admin/editorial-settings"], updated);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      toast({
        title: "Configurações salvas!",
        description: "A Meta Diária Automática já vai respeitar suas editorias e escolha de mídia.",
      });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao salvar configurações",
        description: err.message || "Tente novamente.",
        variant: "destructive",
      });
    },
  });

  const toggleAiCategory = (catValue: string) => {
    setDraftEnabledCategories((prev) => {
      if (prev.includes(catValue)) {
        if (prev.length <= 1) {
          toast({
            title: "Mínimo 1 editoria",
            description: "Mantenha pelo menos uma aba ativa para a IA.",
            variant: "destructive",
          });
          return prev;
        }
        setSettingsDirty(true);
        return prev.filter((c) => c !== catValue);
      }
      setSettingsDirty(true);
      return [...prev, catValue];
    });
  };
  const { data: audienceCities } = useQuery<{
    days: number;
    total: number;
    cities: Array<{ city: string; region: string; country: string; views: number }>;
  }>({
    queryKey: ["/api/admin/audience-cities", cityDays],
    queryFn: async () => {
      const r = await fetch(`/api/admin/audience-cities?days=${cityDays}`, { credentials: "include" });
      if (!r.ok) return { days: cityDays, total: 0, cities: [] };
      return r.json();
    },
    enabled: activeTab === "metricas",
    staleTime: 30_000,
    retry: 1,
  });
  const { data: health, refetch: refetchHealth, isFetching: healthLoading } = useQuery<any>({
    queryKey: ["/api/health"],
    enabled: activeTab === "saude",
  });
  const { data: debugInfo, refetch: refetchDebug } = useQuery<any>({
    queryKey: ["/api/debug"],
    enabled: activeTab === "saude",
  });

  const aiAvailable = Boolean(stats?.aiProviders?.defaultProvider);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/news"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
    queryClient.invalidateQueries({ queryKey: ["/api/news"] });
  };

  // Filtered lists
  const allOriginalArticles = useMemo(() => articles.filter((a) => a.isManual), [articles]);
  const originalVideoCount = useMemo(
    () => allOriginalArticles.filter((a) => getArticleMediaInfo(a).kind === "video").length,
    [allOriginalArticles]
  );
  const originalPhotoCount = allOriginalArticles.length - originalVideoCount;

  const originals = useMemo(() => {
    return allOriginalArticles
      .filter((a) => {
        if (redacaoStatus === "publicados" && a.isDraft) return false;
        if (redacaoStatus === "rascunhos" && !a.isDraft) return false;
        if (redacaoCat !== "todas" && a.category !== redacaoCat) return false;
        if (redacaoMedia !== "todas") {
          const mediaKind = getArticleMediaInfo(a).kind;
          if (redacaoMedia === "video" && mediaKind !== "video") return false;
          if (redacaoMedia === "photo" && mediaKind !== "photo") return false;
        }
        if (redacaoSearch.trim()) {
          const q = redacaoSearch.toLowerCase();
          return a.title.toLowerCase().includes(q) || (a.slug || "").toLowerCase().includes(q);
        }
        return true;
      });
  }, [allOriginalArticles, redacaoSearch, redacaoStatus, redacaoCat, redacaoMedia]);

  const rssList = useMemo(() => {
    return articles
      .filter((a) => !a.isManual)
      .filter((a) => {
        if (radarCat !== "todas" && a.category !== radarCat) return false;
        if (radarSource !== "todas" && a.source !== radarSource) return false;
        if (radarSearch.trim()) {
          const q = radarSearch.toLowerCase();
          return a.title.toLowerCase().includes(q) || a.source.toLowerCase().includes(q);
        }
        return true;
      });
  }, [articles, radarSearch, radarCat, radarSource]);

  const rssSources = useMemo(() => {
    const set = new Set<string>();
    articles.filter((a) => !a.isManual).forEach((a) => set.add(a.source));
    return Array.from(set).sort();
  }, [articles]);

  const derivedStats = useMemo(() => {
    const catMap = new Map<string, { category: string; originals: number; rss: number; views: number }>();
    let originalsPublished = 0;
    let draftsCount = 0;
    let discoverReadyCount = 0;
    let rssCount = 0;
    let totalViews = 0;

    for (const a of articles) {
      const cur = catMap.get(a.category) || { category: a.category, originals: 0, rss: 0, views: 0 };
      if (a.isManual) {
        cur.originals++;
        if (a.isDraft) {
          draftsCount++;
        } else {
          originalsPublished++;
          if (a.content && a.content.trim().length >= 300) discoverReadyCount++;
        }
      } else {
        cur.rss++;
        rssCount++;
      }
      const v = a.views || 0;
      cur.views += v;
      totalViews += v;
      catMap.set(a.category, cur);
    }

    return {
      originalsPublished,
      draftsCount,
      discoverReadyCount,
      rssCount,
      totalViews,
      byCategory: Array.from(catMap.values()).sort((a, b) => b.views - a.views),
    };
  }, [articles]);

  const effectiveOriginalsPublished = stats?.originalsPublished ?? derivedStats.originalsPublished;
  const effectiveDraftsCount = stats?.draftsCount ?? derivedStats.draftsCount;
  const effectiveDiscoverReadyCount = stats?.discoverReadyCount ?? derivedStats.discoverReadyCount;
  const effectiveRssCount = stats?.rssCount ?? derivedStats.rssCount;
  const effectiveTotalViews = stats?.totalViews ?? derivedStats.totalViews;

  const hasPublishedOriginals = effectiveOriginalsPublished > 0;
  const hasDraftOriginals = effectiveDraftsCount > 0;

  useEffect(() => {
    if (redacaoStatus === "rascunhos" && !hasDraftOriginals) {
      setRedacaoStatus("todos");
    } else if (redacaoStatus === "publicados" && !hasPublishedOriginals) {
      setRedacaoStatus("todos");
    }
  }, [redacaoStatus, hasDraftOriginals, hasPublishedOriginals]);

  const CATEGORY_SHORT_LABELS: Record<string, string> = {
    geral: "Geral",
    cidade: "Cidade",
    esportes: "Esportes",
    cultura: "Cultura",
    shows: "Shows",
    gastronomia: "Gastron.",
    internacional: "Internac.",
    "vida-noturna": "Noite",
    "regiao-metropolitana": "Grande Rio",
  };

  const chartByCategory = useMemo(() => {
    const source = stats?.byCategory && stats.byCategory.length > 0 ? stats.byCategory : derivedStats.byCategory;
    return source.map((item) => ({
      ...item,
      label: CATEGORY_SHORT_LABELS[item.category] || item.category,
    }));
  }, [stats?.byCategory, derivedStats.byCategory]);

  const accessedArticles = useMemo(
    () =>
      [...articles]
        .filter((a) => (a.views || 0) > 0)
        .sort((a, b) => {
          const diff = (b.views || 0) - (a.views || 0);
          if (diff !== 0) return diff;
          return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
        }),
    [articles]
  );

  // Mutations
  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/admin/news", data),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Matéria salva!", description: "Registro criado com sucesso." });
      setEditorOpen(false);
      setEditorInitialValues(null);
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      apiRequest("PUT", `/api/admin/news/${encodeURIComponent(id)}`, data),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Atualizado!", description: "Alterações salvas com sucesso." });
      setEditorOpen(false);
      setEditingArticle(null);
    },
    onError: (err: any) => {
      toast({ title: "Erro ao atualizar", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/admin/news/${encodeURIComponent(id)}`),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Removida", description: "Matéria excluída com sucesso." });
    },
    onError: () => {
      toast({ title: "Erro", description: "Falha ao excluir matéria.", variant: "destructive" });
    },
  });

  const reindexMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", "/api/admin/seo/reindex", { id });
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: data.sent ? "Google notificado!" : "Indexing API desabilitada",
        description: data.sent
          ? data.url
          : "Configure GOOGLE_SERVICE_ACCOUNT_JSON em produção para notificar automaticamente.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao reindexar", description: err.message, variant: "destructive" });
    },
  });

  const syncRssMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/news/sync-rss");
      return res.json();
    },
    onSuccess: (data) => {
      invalidateAll();
      toast({ title: "RSS sincronizado", description: `${data.saved} artigos atualizados no radar.` });
    },
    onError: (err: any) => {
      toast({ title: "Erro no RSS", description: err.message, variant: "destructive" });
    },
  });

  const syncEventsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/events/sync");
      return res.json();
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Eventos sincronizados", description: "Agenda atualizada no banco local." });
    },
    onError: (err: any) => {
      toast({ title: "Erro nos eventos", description: err.message, variant: "destructive" });
    },
  });

  const clearCacheMutation = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/cache/clear"),
    onSuccess: () => {
      toast({ title: "Cache limpo", description: "As próximas requisições buscarão dados frescos." });
    },
  });

  const runDailySlotMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/ai/run-daily-slot");
      return res.json();
    },
    onSuccess: (data) => {
      invalidateAll();
      toast({
        title: `Publicado [${data.slot?.slotNumber}/5]`,
        description: data.article?.title || "Matéria publicada com sucesso.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Aviso da Pauta Diária", description: err.message, variant: "destructive" });
    },
  });

  const saveAIMutation = useMutation({
    mutationFn: async (asDraft: boolean) => {
      if (!generatedArticle) throw new Error("Nenhuma matéria gerada");
      const res = await apiRequest("POST", "/api/admin/ai/save", {
        title: selectedTitle || generatedArticle.title,
        description: generatedArticle.description,
        content: generatedArticle.content,
        category: generatedArticle.category,
        tags: generatedArticle.tags,
        imageUrl: generatedArticle.imageUrl,
        isDraft: asDraft,
        mediaPreference: aiMediaPreference,
      });
      return res.json();
    },
    onSuccess: (_, asDraft) => {
      invalidateAll();
      toast({
        title: asDraft ? "Salvo como rascunho" : "Matéria publicada!",
        description: asDraft ? "Você pode revisar na aba Redação." : "Já disponível no portal e sitemaps.",
      });
      setGeneratedArticle(null);
      setSelectedRssIds([]);
      setActiveTab("redacao");
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/logout"),
    onSuccess: () => {
      queryClient.setQueryData(["/api/auth/me"], null);
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      setLocation("/login");
    },
  });

  // Handlers
  const handleSaveEditor = (payload: any) => {
    if (editingArticle) {
      updateMutation.mutate({ id: editingArticle.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const openNewEditor = () => {
    setEditingArticle(null);
    setEditorInitialValues(null);
    setEditorOpen(true);
  };

  const openEditArticle = (article: AdminArticleItem) => {
    setEditingArticle(article);
    setEditorInitialValues(null);
    setEditorOpen(true);
  };

  const openGeneratedInEditor = () => {
    if (!generatedArticle) return;
    setEditingArticle(null);
    setEditorInitialValues({
      title: selectedTitle || generatedArticle.title,
      description: generatedArticle.description,
      content: generatedArticle.content,
      imageUrl: generatedArticle.imageUrl || "",
      category: generatedArticle.category as ArticleFormValues["category"],
      author: user?.name || "Redação Olá Carioca",
      source: "Olá Carioca",
      tagsText: generatedArticle.tags.join(", "),
      isDraft: true,
    });
    setEditorOpen(true);
  };

  const handleGenerateAI = async (overrideIds?: string[], overrideCategory?: string) => {
    const ids = overrideIds ?? selectedRssIds;
    const cat = overrideCategory ?? aiCategory;
    if (overrideCategory) setAiCategory(overrideCategory);
    setActiveTab("estudio");
    setIsGenerating(true);
    setGeneratedArticle(null);
    try {
      const res = await apiRequest("POST", "/api/admin/ai/generate", {
        category: cat,
        tone: aiTone,
        provider: aiProvider,
        focus: aiFocus || undefined,
        articleIds: ids.length > 0 ? ids : undefined,
      });
      const data = (await res.json()) as GeneratedArticle;
      setGeneratedArticle(data);
      setSelectedTitle(data.title);
    } catch (err: any) {
      toast({ title: "Erro na geração IA", description: err.message, variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleRssSelection = (id: string) => {
    setSelectedRssIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev
    );
  };

  const handleDelete = (id: string) => {
    if (confirm("Tem certeza que deseja excluir esta matéria?")) {
      deleteMutation.mutate(id);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 w-full border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <div className="min-w-0 flex items-center gap-3">
            <h1 className="sr-only" data-testid="text-admin-title">
              Redação — Olá Carioca
            </h1>
            <BrandLogo size="sm" showSubline={false} />
            <Badge variant="outline" className="hidden sm:inline-flex border-red-600/40 text-red-600 dark:text-red-400 text-[10px] uppercase tracking-wider font-bold">
              Redação
            </Badge>
            <p className="hidden md:block text-xs text-muted-foreground truncate border-l pl-3">
              {user?.name || "Editor"} · Painel Editorial & Discover
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" asChild>
              <a href="/" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Ver Portal</span>
              </a>
            </Button>
            <ThemeToggle />
            <Button variant="outline" size="sm" onClick={() => logoutMutation.mutate()} data-testid="button-logout">
              <LogOut className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Sair</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">
        {/* Top KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <Card className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Newspaper className="h-3.5 w-3.5 text-green-600" /> Originais Publicadas
            </p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{effectiveOriginalsPublished}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <FileEdit className="h-3.5 w-3.5 text-amber-500" /> Rascunhos
            </p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{effectiveDraftsCount}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-blue-500" /> Prontas p/ Discover
            </p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{effectiveDiscoverReadyCount}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Radar className="h-3.5 w-3.5 text-purple-500" /> Radar RSS
            </p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{effectiveRssCount}</p>
          </Card>
          <Card className="p-4 col-span-2 lg:col-span-1">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 text-primary" /> Leituras Totais
            </p>
            <div className="flex items-baseline justify-between mt-1">
              <p className="text-2xl font-bold tabular-nums">{effectiveTotalViews.toLocaleString("pt-BR")}</p>
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Users className="h-3 w-3" /> {stats?.subscribersCount ?? 0}
              </span>
            </div>
          </Card>
        </div>

        {/* Main Newsroom Tabs */}
        <Tabs value={activeTab} onValueChange={tab => {
          setActiveTab(tab);
          if (tab === "historico") {
            void refreshNews();
            void refetchStats();
          }
        }} className="w-full">
          <TabsList className="flex flex-wrap h-auto gap-1 mb-4">
            <TabsTrigger value="redacao" className="gap-1.5">
              <Newspaper className="h-4 w-4" /> Redação
            </TabsTrigger>
            <TabsTrigger value="historico" className="gap-1.5">
              <History className="h-4 w-4" /> Histórico
            </TabsTrigger>
            <TabsTrigger value="radar" className="gap-1.5">
              <Radar className="h-4 w-4" /> Radar RSS ({effectiveRssCount})
            </TabsTrigger>
            <TabsTrigger value="estudio" className="gap-1.5">
              <Sparkles className="h-4 w-4" /> Estúdio IA
            </TabsTrigger>
            <TabsTrigger value="metricas" className="gap-1.5">
              <BarChart3 className="h-4 w-4" /> Audiência
            </TabsTrigger>
            <TabsTrigger value="saude" className="gap-1.5">
              <Activity className="h-4 w-4" /> Saúde & SEO
            </TabsTrigger>
            <TabsTrigger value="google" className="gap-1.5">
              <Search className="h-4 w-4" /> Envios ao Google
            </TabsTrigger>
            {user?.role === "admin" && (
              <TabsTrigger value="inscritos" className="gap-1.5">
                <Users className="h-4 w-4" /> Inscritos
              </TabsTrigger>
            )}
            <TabsTrigger value="newsletter" className="gap-1.5">
              <Mail className="h-4 w-4" /> Notícias para envio
            </TabsTrigger>
          </TabsList>
          {user?.role === "admin" && <TabsContent value="inscritos"><NewsletterSubscribers /></TabsContent>}
          <TabsContent value="newsletter" forceMount className="data-[state=inactive]:hidden">
            {isLoading ? <p>Carregando notícias…</p> : <NewsletterNews articles={allOriginalArticles} lang={edition} onLang={setEdition} active={activeTab === "newsletter"} />}
          </TabsContent>
          <TabsContent value="historico">
            <PublicationHistory articles={allOriginalArticles} loading={isLoading} failed={historyError}
              refreshing={fetchingNews} urgentTitle={stats?.dailyPlan?.nextSlot?.urgentTitle}
              refresh={() => { void refreshNews(); void refetchStats(); }} />
          </TabsContent>
          <TabsContent value="google"><GoogleDeliveries /></TabsContent>

          {/* ── TAB 1: REDAÇÃO (Matérias Originais) ───────────────────────── */}
          <TabsContent value="redacao" className="space-y-4">
            <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
              <div className="flex flex-wrap gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={redacaoSearch}
                    onChange={(e) => setRedacaoSearch(e.target.value)}
                    placeholder="Buscar por título ou slug..."
                    className="pl-8"
                  />
                </div>
                <Select value={redacaoStatus} onValueChange={setRedacaoStatus}>
                  <SelectTrigger className="w-[165px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos status</SelectItem>
                    {hasPublishedOriginals && (
                      <SelectItem value="publicados">Publicados ({effectiveOriginalsPublished})</SelectItem>
                    )}
                    {hasDraftOriginals && (
                      <SelectItem value="rascunhos">Rascunhos ({effectiveDraftsCount})</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <Select value={redacaoCat} onValueChange={setRedacaoCat}>
                  <SelectTrigger className="w-[155px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas editorias</SelectItem>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={redacaoMedia} onValueChange={setRedacaoMedia}>
                  <SelectTrigger className="w-[175px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas mídias</SelectItem>
                    {originalVideoCount > 0 && (
                      <SelectItem value="video">Vídeos ({originalVideoCount})</SelectItem>
                    )}
                    {originalPhotoCount > 0 && (
                      <SelectItem value="photo">Fotos cinem. ({originalPhotoCount})</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={openNewEditor} data-testid="button-new-article">
                <Plus className="w-4 h-4 mr-2" /> Nova Matéria
              </Button>
            </div>

            <Card className="overflow-x-auto">
              {isLoading ? (
                <div className="p-8 text-center text-muted-foreground">Carregando matérias...</div>
              ) : originals.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <Newspaper className="h-10 w-10 mx-auto text-muted-foreground/50" />
                  <div>
                    <p className="font-semibold">Nenhuma matéria original encontrada ainda</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Crie uma matéria própria ou transforme uma pauta quente na aba <strong>Radar RSS</strong>.
                    </p>
                  </div>
                  <div className="flex justify-center gap-2">
                    <Button onClick={openNewEditor} size="sm">
                      <Plus className="h-4 w-4 mr-1" /> Escrever Matéria
                    </Button>
                    <Button onClick={() => setActiveTab("radar")} variant="outline" size="sm">
                      <Radar className="h-4 w-4 mr-1" /> Abrir Radar RSS
                    </Button>
                  </div>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Matéria</TableHead>
                      <TableHead>Editoria</TableHead>
                      <TableHead>Status / Discover</TableHead>
                      <TableHead>Mídia</TableHead>
                      <TableHead className="text-right">Leituras</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {originals.map((article) => {
                      const discoverOk = isDiscoverOk(article);
                      const media = getArticleMediaInfo(article);
                      return (
                        <TableRow key={article.id} data-testid={`row-article-${article.id}`}>
                          <TableCell className="min-w-[260px] max-w-md">
                            <div className="flex items-center gap-3">
                              {article.imageUrl ? (
                                <img
                                  src={article.imageUrl}
                                  alt=""
                                  className="h-10 w-16 rounded object-cover shrink-0 bg-muted"
                                />
                              ) : (
                                <div className="h-10 w-16 rounded bg-muted shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-sm truncate" data-testid="text-title">{article.title}</p>
                                <p className="text-[11px] text-muted-foreground font-mono truncate">
                                  /noticia/{article.slug || article.id}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={CATEGORY_COLORS[article.category] || ""}>
                              {article.category}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {article.isDraft ? (
                                <Badge variant="outline" data-testid="badge-draft">Rascunho</Badge>
                              ) : (
                                <Badge className="bg-green-500/20 text-green-700 dark:text-green-300 border-0" data-testid="badge-published">
                                  Publicado
                                </Badge>
                              )}
                              {discoverOk && (
                                <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-300 border-0">
                                  Discover OK
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {media.kind === "video" && media.url ? (
                              <a
                                href={media.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={media.reason}
                                className="inline-flex"
                              >
                                <Badge className="bg-purple-500/20 text-purple-700 dark:text-purple-300 border-0 hover:bg-purple-500/30 gap-1">
                                  <Film className="h-3 w-3" />
                                  Vídeo · {media.providerLabel}
                                </Badge>
                              </a>
                            ) : (
                              <Badge
                                variant="outline"
                                title={media.reason}
                                className="border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-500/10 gap-1"
                              >
                                <ImageIcon className="h-3 w-3" />
                                {article.photoMotion ? "Foto · " + media.providerLabel : "Foto cinem."}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {article.views || 0}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {new Date(article.publishedAt).toLocaleDateString("pt-BR")}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon" title="Editar" onClick={() => openEditArticle(article)} data-testid="button-edit">
                                <Edit className="w-4 h-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                title={article.isDraft ? "Publicar" : "Voltar p/ rascunho"}
                                onClick={() => updateMutation.mutate({ id: article.id, data: { isDraft: !article.isDraft } })}
                                data-testid="button-toggle-draft"
                              >
                                {article.isDraft ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                              </Button>
                              <Button variant="ghost" size="icon" title="Abrir no site" asChild>
                                <a href={`/noticia/${encodeURIComponent(article.slug || article.id)}`} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="w-4 h-4" />
                                </a>
                              </Button>
                              {!article.isDraft && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  title="Reenviar p/ Google"
                                  onClick={() => reindexMutation.mutate(article.id)}
                                  disabled={reindexMutation.isPending}
                                >
                                  <Send className="w-4 h-4" />
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" title="Excluir" onClick={() => handleDelete(article.id)} data-testid="button-delete">
                                <Trash2 className="w-4 h-4 text-red-500" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          </TabsContent>

          {/* ── TAB 2: RADAR DE PAUTAS (RSS) ──────────────────────────────── */}
          <TabsContent value="radar" className="space-y-4">
            <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
              <div className="flex flex-wrap gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={radarSearch}
                    onChange={(e) => setRadarSearch(e.target.value)}
                    placeholder="Filtrar pautas do Rio..."
                    className="pl-8"
                  />
                </div>
                <Select value={radarCat} onValueChange={setRadarCat}>
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas editorias</SelectItem>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={radarSource} onValueChange={setRadarSource}>
                  <SelectTrigger className="w-[190px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas as fontes</SelectItem>
                    {rssSources.map((src) => (
                      <SelectItem key={src} value={src}>{src}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedRssIds.length > 0 && (
                  <Button
                    size="sm"
                    className="bg-purple-600 hover:bg-purple-700 text-white"
                    onClick={() => handleGenerateAI(selectedRssIds)}
                  >
                    <Sparkles className="h-4 w-4 mr-1.5" />
                    Gerar Matéria ({selectedRssIds.length})
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => syncRssMutation.mutate()}
                  disabled={syncRssMutation.isPending}
                >
                  <RefreshCw className={`h-4 w-4 mr-1.5 ${syncRssMutation.isPending ? "animate-spin" : ""}`} />
                  Sincronizar RSS
                </Button>
              </div>
            </div>

            <Card className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"></TableHead>
                    <TableHead>Pauta</TableHead>
                    <TableHead>Editoria</TableHead>
                    <TableHead>Fonte</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rssList.slice(0, 60).map((item) => {
                    const checked = selectedRssIds.includes(item.id);
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleRssSelection(item.id)}
                            aria-label={`Selecionar ${item.title}`}
                          />
                        </TableCell>
                        <TableCell className="min-w-[260px] max-w-md">
                          <a
                            href={item.url || `/noticia/${encodeURIComponent(item.id)}`}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="font-medium text-sm hover:underline line-clamp-2"
                          >
                            {item.title}
                          </a>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={CATEGORY_COLORS[item.category] || ""}>
                            {item.category}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {item.source}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(item.publishedAt).toLocaleDateString("pt-BR")}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-700 dark:text-purple-300"
                            onClick={() => handleGenerateAI([item.id], item.category)}
                          >
                            <Sparkles className="h-3.5 w-3.5 mr-1" /> Virar Matéria
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          {/* ── TAB 3: ESTÚDIO IA (Redator → Editor Chefe) ────────────────── */}
          <TabsContent value="estudio" className="space-y-4">
            {stats?.dailyPlan && (
              <Card className="p-4 border-primary/30 bg-primary/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold flex items-center gap-2">
                      Meta Diária Automática ({stats.dailyPlan.publishedToday} / {stats.dailyPlan.quota} hoje)
                      {stats.dailyPlan.remaining === 0 && (
                        <Badge className="bg-green-600 text-white">Meta cumprida</Badge>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Slot 1: Primeira página (alterna <strong>cidade</strong> / <strong>geral</strong>) · Slots 2–3: seções mais lidas · Slots 4–5: alternância entre seções. Publica automaticamente a cada 3h.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => runDailySlotMutation.mutate()}
                    disabled={!aiAvailable || stats.dailyPlan.remaining === 0 || runDailySlotMutation.isPending}
                  >
                    {runDailySlotMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                        Publicando slot...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4 mr-1.5" />
                        Publicar Próximo Slot Agora
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {stats.dailyPlan.nextSlot ? (
                    <Badge variant="outline" className="border-primary/50 text-primary">
                      Próximo: Slot #{stats.dailyPlan.nextSlot.slotNumber} · {stats.dailyPlan.nextSlot.roleLabel} · Editoria: {stats.dailyPlan.nextSlot.category}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-green-500 text-green-700 dark:text-green-300">
                      Todos os {stats.dailyPlan.quota} artigos de hoje já foram publicados
                    </Badge>
                  )}
                  <span className="text-muted-foreground">Mais lidas:</span>
                  {stats.dailyPlan.mostReadRanking.slice(0, 4).map((r) => (
                    <Badge key={r.category} variant="secondary" className="capitalize">
                      {r.category} ({r.views})
                      {r.publishedToday ? " ✓" : ""}
                    </Badge>
                  ))}
                </div>

                {/* User-controlled AI Sections & Media Preference */}
                <div className="border-t border-primary/20 pt-3 space-y-3">
                  <div>
                    <p className="text-xs font-semibold mb-2">
                      Abas permitidas para a IA publicar automaticamente ({draftEnabledCategories.length} ativas)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {CATEGORIES.map((c) => {
                        const active = draftEnabledCategories.includes(c.value);
                        return (
                          <button
                            key={c.value}
                            type="button"
                            onClick={() => toggleAiCategory(c.value)}
                            aria-pressed={active}
                            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                              active
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-muted-foreground border-border hover:text-foreground"
                            }`}
                          >
                            {active && <Check className="h-3 w-3" />}
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-full sm:w-64">
                      <label className="text-xs font-semibold mb-1 block">Mídia automática da IA</label>
                      <Select
                        value={draftDailyMediaMode}
                        onValueChange={(v) => {
                          setDraftDailyMediaMode(v as "auto" | "photo" | "video");
                          setSettingsDirty(true);
                        }}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Automático (cota de vídeos/dia + fotos)</SelectItem>
                          <SelectItem value="photo">Somente fotos em movimento</SelectItem>
                          <SelectItem value="video">Priorizar vídeo seguro em todas</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {draftDailyMediaMode === "auto" && (
                      <div className="w-28">
                        <label className="text-xs font-semibold mb-1 block">Vídeos / dia</label>
                        <Input
                          type="number"
                          min={0}
                          max={15}
                          className="h-9 text-xs"
                          value={draftDailyVideoQuota}
                          onChange={(e) => {
                            const n = Math.max(0, Math.min(15, Math.round(Number(e.target.value) || 0)));
                            setDraftDailyVideoQuota(n);
                            setSettingsDirty(true);
                          }}
                        />
                      </div>
                    )}

                    <Button
                      size="sm"
                      variant={settingsDirty ? "default" : "outline"}
                      disabled={saveEditorialSettingsMutation.isPending || (!settingsDirty && Boolean(editorialSettings))}
                      onClick={() => saveEditorialSettingsMutation.mutate()}
                    >
                      {saveEditorialSettingsMutation.isPending ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                          Salvando...
                        </>
                      ) : settingsDirty ? (
                        "Salvar regras da IA"
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5 mr-1.5" />
                          Regras salvas
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {aiStats && (
                  <div className="pt-3 border-t border-border/60">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Chamadas de IA hoje ({aiStats.day}) · Ordem: Groq → Cloudflare → Gemini
                      </p>
                      <span className="text-[11px] text-muted-foreground">
                        Cloudflare neurons (UTC): <strong>{aiStats.cloudflareNeuronsToday.toLocaleString("pt-BR")}</strong> / {aiStats.cloudflareNeuronsCap.toLocaleString("pt-BR")}{" "}
                        {aiStats.cloudflareMediaReserved > 0
                          ? `(${aiStats.cloudflareMediaReserved.toLocaleString("pt-BR")} reservados p/ foto/vídeo)`
                          : "(visão desligada: 9.500 liberados p/ texto, tradução e repetidas)"}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="rounded-md border bg-background/60 px-3 py-2 text-xs flex items-center justify-between">
                        <span className="font-semibold">1ª Groq</span>
                        <span className="tabular-nums">
                          {aiStats.groqCalls} chamadas
                          {aiStats.groqErrors > 0 ? <span className="text-red-500 ml-1">({aiStats.groqErrors} erros)</span> : null}
                        </span>
                      </div>
                      <div className="rounded-md border bg-background/60 px-3 py-2 text-xs flex items-center justify-between">
                        <span className="font-semibold">2ª Cloudflare</span>
                        <span className="tabular-nums">
                          {aiStats.cloudflareConfigured
                            ? `${aiStats.cloudflareCalls} chamadas${aiStats.cloudflareErrors > 0 ? ` (${aiStats.cloudflareErrors} erros)` : ""}`
                            : "sem chave"}
                        </span>
                      </div>
                      <div className="rounded-md border bg-background/60 px-3 py-2 text-xs flex items-center justify-between">
                        <span className="font-semibold">3ª Gemini</span>
                        <span className="tabular-nums">
                          {aiStats.geminiCalls} chamadas
                          {aiStats.geminiErrors > 0 ? <span className="text-red-500 ml-1">({aiStats.geminiErrors} erros)</span> : null}
                        </span>
                      </div>
                    </div>
                    {aiStats.byModel && aiStats.byModel.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(["dedupe", "vision", "photo-motion", "translation", "video-text", "other"] as const).map((purposeKey) => {
                          const labels: Record<string, string> = {
                            dedupe: "Repetidas (dedupe)",
                            vision: "Visão",
                            "photo-motion": "Movimento",
                            translation: "Tradução",
                            "video-text": "Buscas vídeo",
                            other: "Outros",
                          };
                          const items = (aiStats.byModel || []).filter((m) => m.purpose === purposeKey);
                          if (items.length === 0) return null;
                          const g = items.filter((m) => m.provider === "groq").reduce((s, m) => s + m.calls, 0);
                          const c = items.filter((m) => m.provider === "cloudflare").reduce((s, m) => s + m.calls, 0);
                          const m = items.filter((m) => m.provider === "gemini").reduce((s, m) => s + m.calls, 0);
                          return (
                            <span
                              key={purposeKey}
                              className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/60 tabular-nums"
                            >
                              {labels[purposeKey]}: G {g} · CF {c} · Gem {m}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {aiStats.cooldowns.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {aiStats.cooldowns.map((c) => (
                          <span key={c.model} className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                            Pausa: {c.model} até {new Date(c.unavailableUntil).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            )}

            {statsError && !stats && (
              <Card className="p-4 border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30 flex items-center justify-between gap-3">
                <div className="text-sm">
                  <p className="font-semibold text-red-900 dark:text-red-200">
                    Não foi possível carregar o status dos motores de IA
                  </p>
                  <p className="text-red-800 dark:text-red-300 text-xs mt-0.5">
                    As chaves podem estar ativas normalmente — tente recarregar o status.
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => refetchStats()}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Tentar de novo
                </Button>
              </Card>
            )}

            {stats && !aiAvailable && (
              <Card className="p-4 border-amber-300 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30 flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    Nenhuma chave de IA configurada no servidor
                  </p>
                  <p className="text-amber-800 dark:text-amber-300 text-xs mt-1">
                    Adicione <code>GROQ_API_KEY</code> (grátis), <code>GEMINI_API_KEY</code> (grátis) ou{" "}
                    <code>ANTHROPIC_API_KEY</code> (Claude — recomendado para Editor Chefe) no arquivo <code>.env</code> e reinicie o servidor para liberar a geração em 2 etapas.
                  </p>
                </div>
              </Card>
            )}

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-purple-500" />
                    Estúdio Editorial IA (Redator → Editor Chefe)
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Lê o texto real da fonte selecionada, redige sem clichês, revisa os fatos, sugere 3 títulos Discover e dá nota de 0 a 10.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Badge variant="outline" className={stats?.aiProviders?.anthropic ? "border-green-500 text-green-700 dark:text-green-300" : "opacity-50"}>
                    Claude {stats?.aiProviders?.anthropic ? "OK" : "Off"}
                  </Badge>
                  <Badge variant="outline" className={stats?.aiProviders?.gemini ? "border-green-500 text-green-700 dark:text-green-300" : "opacity-50"}>
                    Gemini {stats?.aiProviders?.gemini ? "OK" : "Off"}
                  </Badge>
                  <Badge variant="outline" className={stats?.aiProviders?.groq ? "border-green-500 text-green-700 dark:text-green-300" : "opacity-50"}>
                    Groq {stats?.aiProviders?.groq ? "OK" : "Off"}
                  </Badge>
                </div>
              </div>

              {selectedRssIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 rounded px-3 py-2">
                  <span className="font-medium text-purple-700 dark:text-purple-300">
                    {selectedRssIds.length} pauta(s) selecionada(s) do Radar RSS
                  </span>
                  <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setSelectedRssIds([])}>
                    Limpar seleção
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">Editoria</label>
                  <Select value={aiCategory} onValueChange={setAiCategory}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Tom editorial</label>
                  <Select value={aiTone} onValueChange={setAiTone}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="jornalistico">Jornalístico (G1/O Globo)</SelectItem>
                      <SelectItem value="descontraido">Descontraído Carioca</SelectItem>
                      <SelectItem value="analitico">Analítico</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Motor de IA</label>
                  <Select value={aiProvider} onValueChange={(v) => setAiProvider(v as any)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Automático (melhor ativo)</SelectItem>
                      <SelectItem value="anthropic">Claude (Anthropic)</SelectItem>
                      <SelectItem value="gemini">Gemini (Google)</SelectItem>
                      <SelectItem value="groq">Groq (GPT-OSS 120B — Grátis)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Mídia</label>
                  <Select value={aiMediaPreference} onValueChange={(v) => setAiMediaPreference(v as "auto" | "photo" | "video")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Automático (regra do dia)</SelectItem>
                      <SelectItem value="photo">Foto (com movimento)</SelectItem>
                      <SelectItem value="video">Vídeo (se houver seguro)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Foco / palavra-chave (opcional)</label>
                  <Input
                    value={aiFocus}
                    onChange={(e) => setAiFocus(e.target.value)}
                    placeholder="Ex: CET-Rio, Copacabana, Flamengo"
                  />
                </div>
              </div>

              <Button
                onClick={() => handleGenerateAI()}
                disabled={isGenerating || !aiAvailable}
                className="bg-purple-600 hover:bg-purple-700 text-white"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Redator e Editor Chefe trabalhando...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-2" />
                    Gerar Matéria Completa (2 Etapas)
                  </>
                )}
              </Button>
            </Card>

            {generatedArticle && (
              <Card className="p-5 space-y-4 border-purple-300 dark:border-purple-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge
                      className={
                        generatedArticle.qualityScore >= 8
                          ? "bg-green-600 text-white"
                          : generatedArticle.qualityScore >= 7.5
                            ? "bg-amber-500 text-white"
                            : "bg-red-500 text-white"
                      }
                    >
                      Nota Editor Chefe: {generatedArticle.qualityScore}/10
                    </Badge>
                    <Badge variant="outline">{generatedArticle.wordCount} palavras</Badge>
                    <Badge variant="outline" className="capitalize">
                      {generatedArticle.providerUsed === "anthropic"
                        ? "Claude"
                        : generatedArticle.providerUsed === "groq"
                          ? "Groq (GPT-OSS 120B)"
                          : "Gemini"}
                    </Badge>
                  </div>
                </div>

                {/* Headline options */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Escolha o título Discover ({generatedArticle.titleOptions.length} sugestões):
                  </p>
                  {generatedArticle.titleOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSelectedTitle(opt)}
                      className={`w-full text-left text-sm rounded-md border px-3 py-2 transition-colors flex items-center justify-between gap-2 ${
                        selectedTitle === opt
                          ? "border-purple-500 bg-purple-50 dark:bg-purple-950/40 font-semibold"
                          : "hover:bg-muted"
                      }`}
                    >
                      <span>{opt}</span>
                      {selectedTitle === opt && <Check className="h-4 w-4 text-purple-600 shrink-0" />}
                    </button>
                  ))}
                </div>

                {generatedArticle.reviewNotes.length > 0 && (
                  <div className="rounded-md bg-muted/50 p-3 text-xs space-y-1">
                    <p className="font-semibold">Observações do Editor Chefe:</p>
                    <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
                      {generatedArticle.reviewNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t pt-4">
                  <div className="md:col-span-2 space-y-2">
                    <p className="text-sm font-medium text-muted-foreground">{generatedArticle.description}</p>
                    <div
                      className="prose prose-sm dark:prose-invert max-w-none"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(generatedArticle.content) }}
                    />
                  </div>
                  <div className="space-y-3">
                    {generatedArticle.imageUrl && (
                      <div className="overflow-hidden rounded-lg border">
                        <img src={generatedArticle.imageUrl} alt="" className="w-full aspect-[16/9] object-cover" />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {generatedArticle.tags.map((t) => (
                        <span key={t} className="text-[11px] bg-muted px-2 py-0.5 rounded-full">#{t}</span>
                      ))}
                    </div>
                    {generatedArticle.sources.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        <strong>Fontes:</strong> {generatedArticle.sources.join(", ")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 border-t pt-4">
                  <Button
                    onClick={() => saveAIMutation.mutate(false)}
                    disabled={saveAIMutation.isPending}
                    className="bg-green-600 hover:bg-green-700 text-white"
                  >
                    Publicar agora
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => saveAIMutation.mutate(true)}
                    disabled={saveAIMutation.isPending}
                  >
                    Salvar como rascunho
                  </Button>
                  <Button variant="secondary" onClick={openGeneratedInEditor}>
                    <Edit className="h-4 w-4 mr-1.5" /> Abrir no Editor para ajustar
                  </Button>
                  <Button variant="ghost" onClick={() => setGeneratedArticle(null)}>
                    Descartar
                  </Button>
                </div>
              </Card>
            )}
          </TabsContent>

          {/* ── TAB 4: AUDIÊNCIA & MÉTRICAS ───────────────────────────────── */}
          <TabsContent value="metricas" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card className="p-5">
                <h3 className="text-base font-bold mb-4">Leituras por Editoria</h3>
                <div className="h-64 w-full">
                  {chartByCategory.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                      Carregando dados por editoria...
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartByCategory} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={48} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--card))",
                            borderColor: "hsl(var(--border))",
                            color: "hsl(var(--foreground))",
                            borderRadius: "8px",
                          }}
                        />
                        <Bar dataKey="views" name="Leituras" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>

              <Card className="p-5">
                <h3 className="text-base font-bold mb-4">Originais vs Radar RSS por Editoria</h3>
                <div className="h-64 w-full">
                  {chartByCategory.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                      Carregando dados por editoria...
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartByCategory} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={48} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--card))",
                            borderColor: "hsl(var(--border))",
                            color: "hsl(var(--foreground))",
                            borderRadius: "8px",
                          }}
                        />
                        <Bar dataKey="originals" name="Originais" fill="#16a34a" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="rss" name="RSS" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>
            </div>

            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-base font-bold">Cidades dos Leitores</h3>
                  <p className="text-xs text-muted-foreground">
                    Geolocalização agregada pela Vercel (sem armazenar IP pessoal) · ativo desde 27/12/2026 (leituras de matérias)
                  </p>
                  {audienceCities && audienceCities.total > 0 && (
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Total no período: <strong>{audienceCities.total}</strong>{" "}
                      {audienceCities.total === 1 ? "leitura" : "leituras"} em{" "}
                      <strong>{audienceCities.cities.length}</strong>{" "}
                      {audienceCities.cities.length === 1 ? "cidade" : "cidades"}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {([1, 7, 30] as const).map((d) => (
                    <Button
                      key={d}
                      size="sm"
                      variant={cityDays === d ? "default" : "outline"}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setCityDays(d)}
                    >
                      {d === 1 ? "Hoje" : `${d} dias`}
                    </Button>
                  ))}
                </div>
              </div>
              {!audienceCities || audienceCities.cities.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  Ainda coletando dados — as cidades aparecerão automaticamente conforme leitores acessarem as notícias.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {audienceCities.cities.map((c, idx) => {
                    const pct = audienceCities.total > 0 ? Math.round((c.views / audienceCities.total) * 100) : 0;
                    const label = [c.city, c.region].filter(Boolean).join(", ");
                    return (
                      <div key={`${c.city}-${c.region}-${c.country}`} className="space-y-1">
                        <div className="flex items-center justify-between text-sm gap-3">
                          <span className="font-medium truncate">
                            {idx + 1}. {label} {c.country && c.country !== "BR" ? `(${c.country})` : ""}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {c.views} {c.views === 1 ? "leitura" : "leituras"} · {pct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${Math.max(2, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="text-base font-bold">Todos os Artigos Acessados</h3>
                <Badge variant="outline" className="tabular-nums">
                  {accessedArticles.length} {accessedArticles.length === 1 ? "artigo" : "artigos"} ·{" "}
                  {accessedArticles.reduce((sum, a) => sum + (a.views || 0), 0).toLocaleString("pt-BR")} leituras
                </Badge>
              </div>
              <div className="space-y-2">
                {accessedArticles.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">Nenhum dado de acesso ainda.</p>
                ) : (
                  accessedArticles.map((article, idx) => (
                    <div
                      key={article.id}
                      className="flex justify-between items-center p-3 border rounded-lg hover:bg-muted/30 transition-colors gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-sm font-bold text-muted-foreground w-8 text-center shrink-0 tabular-nums">{idx + 1}º</span>
                        <div className="min-w-0">
                          <a
                            href={`/noticia/${encodeURIComponent(article.slug || article.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-sm hover:underline truncate block"
                          >
                            {article.title}
                          </a>
                          <p className="text-xs text-muted-foreground capitalize">
                            {article.category} · {article.isManual ? "Original" : article.source}
                          </p>
                        </div>
                      </div>
                      <Badge variant="secondary" className="shrink-0 tabular-nums">
                        <Eye className="w-3.5 h-3.5 mr-1" /> {article.views || 0}
                      </Badge>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </TabsContent>

          {/* ── TAB 5: SAÚDE & SEO ────────────────────────────────────────── */}
          <TabsContent value="saude" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Diagnóstico de Serviços & Operação SEO</h2>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => syncRssMutation.mutate()} disabled={syncRssMutation.isPending}>
                  <RefreshCw className={`h-4 w-4 mr-1.5 ${syncRssMutation.isPending ? "animate-spin" : ""}`} />
                  Sincronizar RSS
                </Button>
                <Button size="sm" variant="outline" onClick={() => syncEventsMutation.mutate()} disabled={syncEventsMutation.isPending}>
                  <RefreshCw className={`h-4 w-4 mr-1.5 ${syncEventsMutation.isPending ? "animate-spin" : ""}`} />
                  Sincronizar Eventos
                </Button>
                <Button size="sm" variant="outline" onClick={() => clearCacheMutation.mutate()} disabled={clearCacheMutation.isPending}>
                  <Trash className="h-4 w-4 mr-1.5" />
                  Limpar Cache
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    refetchHealth();
                    refetchDebug();
                  }}
                  disabled={healthLoading}
                >
                  <Database className="h-4 w-4 mr-1.5" />
                  Atualizar Status
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {health?.apis &&
                Object.entries(health.apis).map(([key, api]: [string, any]) => {
                  const isOk = api.status === "active";
                  const isOff = api.status === "not_configured";
                  return (
                    <Card key={key} className="p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-sm">{api.name}</p>
                        <Badge
                          variant="outline"
                          className={
                            isOk
                              ? "border-green-500 text-green-700 dark:text-green-300"
                              : isOff
                                ? "border-amber-500 text-amber-700 dark:text-amber-300"
                                : "border-red-500 text-red-700 dark:text-red-300"
                          }
                        >
                          {isOk ? "Ativo" : isOff ? "Não configurado" : "Erro"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{api.message}</p>
                    </Card>
                  );
                })}
            </div>

            <Card className="p-5 space-y-3">
              <h3 className="text-base font-bold">Auditoria Rápida de Indexação & Monetização</h3>
              <div className="flex flex-wrap gap-2">
                {["/sitemap.xml", "/sitemap-news.xml", "/rss.xml", "/robots.txt", "/ads.txt"].map((path) => (
                  <Button key={path} variant="outline" size="sm" asChild>
                    <a href={path} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                      {path}
                    </a>
                  </Button>
                ))}
              </div>
              {debugInfo && (
                <p className="text-xs text-muted-foreground pt-2">
                  Banco: <strong>{debugInfo.db?.status}</strong> · Artigos recentes: <strong>{debugInfo.db?.articleCount}</strong> · Cache RSS: <strong>{debugInfo.rssCache?.size}</strong> itens
                </p>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      <ArticleEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        editingArticle={editingArticle}
        initialValues={editorInitialValues}
        defaultAuthor={user?.name || "Redação Olá Carioca"}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSaveEditor}
        aiAvailable={aiAvailable}
      />
    </div>
  );
}
