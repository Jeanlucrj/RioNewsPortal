import { lazy, Suspense } from "react";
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

// Protected route wrapper
function ProtectedRoute({ component: Component }: { component: React.ComponentType }) {
  const { data: user, isLoading, isFetching } = useQuery<{
    username?: string;
    mustChangePassword?: boolean;
  } | null>({
    queryKey: ["/api/auth/me"],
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
import { useEffect } from "react";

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
          <Toaster />
          <Router />
        </TooltipProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;
