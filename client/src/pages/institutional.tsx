import { useEffect, type ReactNode } from "react";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { Link } from "wouter";

function InstitutionalLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} — Olá Carioca`;
    return () => {
      document.title = "Olá Carioca - Portal de Notícias do Rio de Janeiro";
    };
  }, [title]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12">
        <nav className="text-sm text-muted-foreground mb-6">
          <Link href="/" className="hover:text-foreground">Home</Link>
          {" / "}
          <span>{title}</span>
        </nav>
        <h1 className="text-3xl sm:text-4xl font-bold font-serif mb-3">{title}</h1>
        <p className="text-muted-foreground mb-8 pb-6 border-b">{description}</p>
        <div className="prose prose-lg dark:prose-invert max-w-none space-y-4">
          {children}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export function AboutPage() {
  return (
    <InstitutionalLayout
      title="Sobre Nós"
      description="Conheça a missão editorial, o expediente e o compromisso com a informação local do Rio de Janeiro."
    >
      <p>
        O <strong>Olá Carioca</strong> (olacarioca.com.br) é um portal independente de notícias dedicado ao cotidiano do Rio de Janeiro e da Região Metropolitana. Nossa cobertura prioriza informações úteis para quem vive, trabalha e visita a cidade: trânsito, mobilidade, serviços públicos, clima, benefícios estaduais e municipais, cultura, gastronomia, shows e esportes cariocas.
      </p>
      <h2>Linha Editorial</h2>
      <p>
        Nosso objetivo é entregar notícias claras, diretas e verificadas, com leitura confortável em dispositivos móveis. Trabalhamos com apuração própria, curadoria de múltiplas fontes públicas e revisão editorial para dar contexto prático ao leitor carioca — sem sensacionalismo e sem títulos enganosos.
      </p>
      <h2>Expediente e Transparência</h2>
      <ul>
        <li><strong>Publicação:</strong> Olá Carioca</li>
        <li><strong>Redação:</strong> Rio de Janeiro — RJ, Brasil</li>
        <li><strong>E-mail editorial:</strong> contato@olacarioca.com.br</li>
      </ul>
      <h2>Política de Correções</h2>
      <p>
        Caso identifique qualquer erro factual, dado desatualizado ou necessidade de direito de resposta, entre em contato pelo e-mail acima informando o link da matéria. Atualizamos e sinalizamos correções com agilidade e transparência.
      </p>
    </InstitutionalLayout>
  );
}

export function ContactPage() {
  return (
    <InstitutionalLayout
      title="Contato"
      description="Canais diretos com a redação, atendimento ao leitor e área comercial do Olá Carioca."
    >
      <p>
        Fale com nossa equipe para sugestões de pauta, correções, envios de assessoria de imprensa, parcerias ou publicidade.
      </p>
      <h2>Redação e Sugestões de Pauta</h2>
      <p>
        Envie informações, notas oficiais e releases para:{" "}
        <a href="mailto:contato@olacarioca.com.br">contato@olacarioca.com.br</a>
      </p>
      <h2>Correções e Direito de Resposta</h2>
      <p>
        Inclua no assunto <strong>[Correção]</strong> e o endereço da notícia para atendimento prioritário pela nossa equipe editorial.
      </p>
      <h2>Comercial e Publicidade</h2>
      <p>
        Para formatos de mídia, patrocínio de seções ou projetos especiais voltados ao público do Rio de Janeiro, utilize o mesmo canal com o assunto <strong>[Comercial]</strong>.
      </p>
      <h2>Prazo de Resposta</h2>
      <p>
        Respondemos mensagens em horário comercial (segunda a sexta-feira, das 9h às 18h, horário de Brasília), normalmente em até 2 dias úteis.
      </p>
    </InstitutionalLayout>
  );
}

export function PrivacyPage() {
  return (
    <InstitutionalLayout
      title="Política de Privacidade"
      description="Como coletamos, utilizamos e protegemos seus dados conforme a LGPD (Lei nº 13.709/2018) e diretrizes de publicidade."
    >
      <p>
        <em>Última atualização: {new Date().getFullYear()}.</em>
      </p>
      <p>
        O <strong>Olá Carioca</strong> respeita a privacidade de seus leitores e atua em conformidade com a Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018).
      </p>
      <h2>1. Dados Coletados</h2>
      <ul>
        <li><strong>Newsletter:</strong> quando você se inscreve voluntariamente, armazenamos seu endereço de e-mail apenas para envio de boletins de notícias.</li>
        <li><strong>Métricas de audiência:</strong> o cookie oc_reader contém um código aleatório que expira 24 horas após o último acesso a uma matéria. Usamos uma chave diferente por matéria para evitar contagens repetidas no mesmo navegador por 24 horas. A rotina de limpeza remove as chaves vencidas e preserva os totais.</li>
        <li><strong>Dados técnicos de acesso:</strong> registros padrão de servidor (como navegador e horário da requisição) podem ser usados exclusivamente para segurança e estabilidade do portal.</li>
      </ul>
      <h2>2. Publicidade e Cookies (Google AdSense)</h2>
      <p>
        Este site pode exibir anúncios fornecidos pelo <strong>Google AdSense</strong> e parceiros de publicidade. O Google e seus parceiros podem utilizar cookies (como o cookie DoubleClick) para veicular anúncios com base nas visitas anteriores do usuário a este ou a outros sites na internet.
      </p>
      <p>
        Você pode desativar a publicidade personalizada a qualquer momento acessando as{" "}
        <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">
          Configurações de Anúncios do Google
        </a>{" "}
        ou gerenciar cookies diretamente nas configurações do seu navegador.
      </p>
      <h2>3. Seus Direitos (LGPD)</h2>
      <p>
        Você tem direito a solicitar confirmação, acesso, correção ou exclusão de seus dados pessoais (como descadastramento da newsletter) enviando uma solicitação para{" "}
        <a href="mailto:contato@olacarioca.com.br">contato@olacarioca.com.br</a>.
      </p>
      <h2>4. Links Externos</h2>
      <p>
        Algumas matérias contêm links para sites e fontes externas. Não nos responsabilizamos pelas políticas de privacidade ou conteúdo de sites de terceiros.
      </p>
    </InstitutionalLayout>
  );
}

export function TermsPage() {
  return (
    <InstitutionalLayout
      title="Termos de Uso"
      description="Condições gerais para acesso e utilização do portal Olá Carioca."
    >
      <p>
        Ao acessar o <strong>Olá Carioca</strong> (olacarioca.com.br), você concorda com os termos e condições abaixo.
      </p>
      <h2>1. Uso do Conteúdo</h2>
      <p>
        Os textos originais, identidade visual e organização editorial do portal são protegidos por direitos autorais. É permitida a citação de trechos curtos com crédito explícito e link para a matéria original no Olá Carioca. A reprodução integral automatizada ou comercial sem autorização prévia é proibida.
      </p>
      <h2>2. Créditos a Fontes Externas</h2>
      <p>
        Quando o portal referencia informações de órgãos públicos, agências ou outros veículos de imprensa, os devidos créditos e links para as fontes originais são informados.
      </p>
      <h2>3. Precisão e Responsabilidade</h2>
      <p>
        Buscamos manter todas as informações atualizadas e precisas, especialmente em temas de utilidade pública (como trânsito, horários e serviços). Ainda assim, recomendamos sempre confirmar dados críticos diretamente nos canais oficiais antes de tomar decisões importantes.
      </p>
      <h2>4. Alterações</h2>
      <p>
        Estes Termos de Uso podem ser atualizados periodicamente para refletir mudanças editoriais, legais ou técnicas do portal.
      </p>
    </InstitutionalLayout>
  );
}
