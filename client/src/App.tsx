import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Home from "@/pages/home";
import Category from "@/pages/category";
import Article from "@/pages/article";
import { LanguageProvider } from "@/lib/i18n";

// Core reader routes (Home, Category, Article) ship in the main bundle for instant navigation
const Login = lazy(() => import("@/pages/login"));
const Register = lazy(() => import("@/pages/register"));
const Admin = lazy(() => import("@/pages/admin"));
const ForcePasswordChange = lazy(() => import("@/components/force-password-change"));
const NotFound = lazy(() => import("@/pages/not-found"));
const TagPage = lazy(() => import("@/pages/tag"));
const AboutPage = lazy(() => import("@/pages/institutional").then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import("@/pages/institutional").then((m) => ({ default: m.ContactPage })));
const PrivacyPage = lazy(() => import("@/pages/institutional").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("@/pages/institutional").then((m) => ({ default: m.TermsPage })));

function PageLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center text-muted-foreground">Carregando...</div>
    </div>
  );
}

function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error || "");
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg);
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Erro inesperado ao carregar a página." };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AppErrorBoundary]", error, info);
    if (isChunkLoadError(error)) {
      try {
        const key = "oc_chunk_reload_at";
        const last = Number(sessionStorage.getItem(key) || "0");
        if (Date.now() - last >= 15_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-md w-full rounded-xl border bg-card p-6 text-center space-y-4 shadow-lg">
            <h1 className="text-lg font-bold">Não foi possível carregar esta página</h1>
            <p className="text-sm text-muted-foreground">
              Pode ter ocorrido uma atualização recente do site. Clique abaixo para recarregar.
            </p>
            {this.state.message && (
              <p className="text-xs font-mono text-muted-foreground bg-muted rounded p-2 break-words">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Protected route wrapper
function ProtectedRoute({ component: Component }: { component: React.ComponentType }) {
  const { data: user, isLoading, isFetching } = useQuery<{
    username?: string;
    mustChangePassword?: boolean;
  } | null>({
    queryKey: ["/api/auth/me"],
    staleTime: 0,
  });

  if (isLoading || (!user && isFetching)) {
    return <PageLoading />;
  }

  if (!user) {
    return <Redirect to="/login" />;
  }

  if (user.mustChangePassword) {
    return <ForcePasswordChange username={user.username} />;
  }

  return <Component />;
}

import { useLocation } from "wouter";
import { useEffect, useRef } from "react";

const TAB_REFRESH_AFTER_MS = 5 * 60 * 1000;

/**
 * Refreshes news listings automatically when the reader returns to the tab
 * after >= 5 minutes away, preserving the current scroll position.
 */
function TabReturnRefresh() {
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === "visible" && hiddenAtRef.current !== null) {
        const awayMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (awayMs >= TAB_REFRESH_AFTER_MS) {
          queryClient.invalidateQueries({
            predicate: (q) => {
              const first = q.queryKey[0];
              return typeof first === "string" && first.startsWith("/api/news");
            },
          });
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return null;
}

function ScrollToTop() {
  const [pathname] = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Router() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageLoading />}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/login" component={Login} />
        <Route path="/register" component={Register} />
        <Route path="/admin">
          <ProtectedRoute component={Admin} />
        </Route>
        <Route path="/categoria/:category" component={Category} />
        <Route path="/noticia/:id" component={Article} />
        <Route path="/tag/:tag" component={TagPage} />
        <Route path="/sobre" component={AboutPage} />
        <Route path="/contato" component={ContactPage} />
        <Route path="/privacidade" component={PrivacyPage} />
        <Route path="/termos" component={TermsPage} />
        <Route component={NotFound} />
      </Switch>
      </Suspense>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <TooltipProvider>
          <TabReturnRefresh />
          <Toaster />
          <AppErrorBoundary>
            <Router />
          </AppErrorBoundary>
        </TooltipProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;
