# Regras do Projeto — Olá Carioca (`RioNewsPortal`)

## Mídia da Redação (Fotos e Vídeos) — 100% Automático

1. **Ordem obrigatória das fontes gratuitas de FOTOS**:
   1. **Agência Brasil** (`agenciabrasil.ebc.com.br/fotos`): use **somente** fotos com crédito `"Nome do fotógrafo/Agência Brasil"`. Recuse fotos com `"direitos reservados"`, `"divulgação"` ou crédito de outra agência/clube/pessoa.
   2. **Wikimedia Commons** (API oficial): use **somente** domínio público, `CC0`, `CC BY` e `CC BY-SA`, conferindo autor e link da licença. Excelente para lugares do RJ (Maracanã, Nilton Santos, São Januário, Niterói, Caminho Niemeyer, BR-101, Méier, Vila Isabel).
   3. **Pexels**: somente se as duas primeiras não tiverem foto aprovada do assunto. Nunca salve links expirantes `pixabay.com/get/*`.
   4. **Arte neutra do Olá Carioca** (`https://olacarioca.com.br/og-default.png`): somente se nenhuma foto for aprovada. A matéria nunca fica parada e uma nova busca roda automaticamente na próxima rodada.

2. **Crédito e licença obrigatórios (computador e celular)**:
   - Toda foto exibida na matéria mostra o crédito logo abaixo da imagem (`PhotoCreditCaption`): autor e fonte.
   - No **Wikimedia Commons**, inclua também a licença com link clicável.
   - Se a foto não for do fato exato noticiado, prefixe com **`Foto de arquivo`**.
   - **Sem autor ou licença confirmados, não use a foto.**
   - Proibido usar fotos da Riotur, de clubes, da CBF, do ge, do Google ou de redes sociais.
   - Em matéria de crime, nunca use foto de pessoa que não seja a da notícia.

3. **Trocar vídeo por vídeo (Pexels e Pixabay) — regras permanentes por TEMA**:
   - **Proibido criar regras com nome de matéria, título ou pessoa** em `buildSubjectVideoQueries` (`server/services/stock-video-service.ts`). Use apenas regras gerais por **TEMA** (`basquete`, `futebol`, `limpeza urbana`, `trânsito`, `polícia`, `saúde`, `energia/clima`, `solidariedade`, `gastronomia`, `arte`, `cinema`, `shows`, `carnaval`, `réveillon`). Para outros temas, a IA cria 6 buscas (4 EN + 2 PT).
   - Vídeo estrangeiro ou sem relação não ocupa vaga: pagine páginas 1–3 do Pexels e Pixabay até ter candidatos válidos suficientes.
   - **Fila automática universal (`repairPendingEditorialMedia`)**:
     - Inclui **toda** matéria da Redação dos últimos 7 dias: (1º) vídeo quebrado, (2º) matéria nova / **sem registro** em `editorial_videos` (falha temporária), (3º) `[foto-temporaria]` ou recusas antigas (`"Sem vídeo exclusivo compatível"` / `"Sem vídeo fiel aprovado"`), girando pela tentativa mais antiga.
     - Guias com `guideUpdate.videoUrl` próprio ficam fora da fila.
     - Respeita `dailyVideoQuota` pela data de publicação (BRT); troca de vídeo quebrado **não** conta no limite.
     - Salva cada item imediatamente ao terminar e para antes dos 60s (`maxDurationMs = 45s`) — o restante segue na próxima rodada do agendamento `media-repair`.
   - Nunca repita o mesmo vídeo ou a mesma foto em duas matérias.

4. **Conferência obrigatória por IA com visão (nota mínima 8/10)**:
   - O vídeo é **ilustrativo**: não reprove apenas por não mostrar a pessoa, o clube ou o fato exato. Se mostrar claramente o tema principal sem contradição, a nota é ≥ 8.
   - Antes de salvar qualquer foto ou vídeo, envie a **foto** ou **3 quadros do vídeo** (início, meio e fim, via `video_pictures` do Pexels) junto com o título, lead e descrição/URL dos metadados.
   - Aprove **somente** com `matchesSubject === true`, `placeOk === true` e `score >= 8` (fail-closed: se a IA falhar, recusa).
   - Reprove sempre: outro assunto, outro esporte (ex.: futebol em basquete), outro país ou cidade reconhecível, placa em inglês em matéria do Brasil, viatura estrangeira ou pessoas que pareçam ser os protagonistas reais da notícia.
   - Matérias de **Niterói** nunca podem usar cartão-postal do Rio (Cristo Redentor, Pão de Açúcar, Copacabana, Ipanema, Corcovado, Arcos da Lapa).

5. **Sem reservas genéricas fora do contexto**:
   - `SAFE_THEMATIC_RULES` desativado em `server/services/stock-video-service.ts`.
   - Reservas `"city skyline dusk"` e vistas genéricas do Rio removidas de `server/services/ai-editorial-service.ts`.

6. **Conferência diária automática (últimos 7 dias)**:
   - Uma vez por dia, confira matérias da Redação dos últimos 7 dias e troque automaticamente o que não abre ou estiver pendente/reprovado (vídeo por vídeo, foto por foto).
   - Não refaça a conferência do que já foi aprovado pela visão e continua abrindo normalmente.

7. **Preservação editorial**:
   - Correções de mídia nunca alteram título, texto, data de publicação ou slug/URL das matérias.
   - Sempre salve backup da foto e do vídeo antigos antes de substituições em lote.

8. **Capa sem foto, buscas de foto, lugar estrangeiro e privacidade**:
   - Matéria com `imageUrl` vazia ou `og-default.png` **não** entra em `/api/news/originals` (filtrado **antes** do `slice`), nem no `heroPool` nem na faixa da Redação; continua publicada e volta sozinha quando ganhar foto.
   - `heroPool` da Home exibe no máximo **1 matéria por assunto** (`selectHeroPool` em `shared/editorial-hero.ts`).
   - Antes de publicar na Redação (`daily-editorial-runner.ts`), compare contra as matérias da Redação das últimas 24h via `isSameFactAsRecentRedacao` (`confirmSameFactBatchWithAI`); mesmo fato sem novidade relevante é pulado.
   - Em `licensed-photo-sources.ts`, **proibido** usar as 5 primeiras palavras do título em PT, `"newspaper journalism desk"` em EN, regras com nome de matéria específica ou e-mail pessoal no `USER_AGENT` (use `"OlaCarioca/1.0 (https://olacarioca.com.br)"`).
   - A IA cria **4 buscas PT + 4 EN** (variando por `attemptNumber` no reparo). Fallback sem IA: bairro/cidade citada + `"Rio de Janeiro"` + rua/praia/centro. Último recurso antes de `og-default.png`: foto licenciada do lugar citado como `Foto de arquivo`.
   - Sempre passe **`alt + sourceUrl`** para `compatibleClip` / `hasForeignPlace` e `verifyMediaWithVision` (foto e vídeo). `FOREIGN_CITY_VIDEO_RE` inclui países e nacionalidades em PT e EN com equivalência bilíngue (`PLACE_EQUIVALENT_GROUPS`).
   - O agendamento `media-repair` roda a cada **30 minutos** (`14,44 * * * *`) para recuperar fotos pendentes rapidamente.

## Ordem Permanente de IA em Todo o Site

1. **Prioridade única centralizada (`server/services/ai-provider-guard.ts`)**:
   - **1ª Groq** (grátis) → **2ª Cloudflare Workers AI** (grátis) → **3ª Gemini** (última reserva).
   - Vale para todo o site: conferência de foto/vídeo, movimento de foto, textos de vídeo, redação e traduções.
   - Só passe para a próxima IA quando a anterior estiver no limite (HTTP `429`/cooldown), fora do ar ou devolver resposta inválida.
   - **Reprovação válida é resultado final**: nunca consulte outra IA para tentar aprovar uma mídia já reprovada.
   - Se as três falharem, **não aprove** (fail-closed) e deixe na fila para a próxima rodada.

2. **Reserva do modelo de visão no Groq**:
   - `qwen/qwen3.8-27b` é reservado **exclusivamente** para conferência visual (`media-vision-guard.ts` e `photo-motion.ts`).
   - Traduções (`translation-service.ts`) e textos de vídeo (`stock-video-service.ts`) usam `openai/gpt-oss-20b` e `openai/gpt-oss-120b` (tente ambos antes de cair para Cloudflare/Gemini).
   - Em vídeo, junte os 3 quadros em uma única imagem compacta (`960×180` JPEG) via `sharp` para reduzir tokens.
   - Não reconfira vídeo já reprovado para a mesma matéria (`editorial_video_rejections`).
   - No erro HTTP `429`, leia `retry-after`, grave o cooldown em `ai_model_cooldowns`, pule o modelo até o prazo vencer e volte sozinho ao Groq quando renovar.

3. **Cloudflare Workers AI (2ª opção grátis)**:
   - Variáveis: `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_AI_TOKEN` (somente no `.env` e na Vercel Production; nunca exiba ou grave valores). Sem elas, passe direto ao Gemini.
   - Endpoint compatível com OpenAI: `https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`.
   - **Separação de modelos**:
     - Tarefas simples (`video-text`/buscas): `@cf/meta/llama-3.1-8b-instruct-fast` (reserva Mistral).
     - **Traduções**: `@cf/mistralai/mistral-small-3.1-24b-instruct` (melhor que Llama 8B nos 7 idiomas; nunca usar Llama 8B).
     - **Redação (`callLLM`)**: **nunca** use Llama 8B; desligada por padrão (`CLOUDFLARE_EDITORIAL_ENABLED=true`) até passar 5/5 matérias sem fatos/rótulos extras vs Groq (ex.: Mistral adicionou `"O criminoso"` fora da fonte). Enquanto isso, redação segue `Groq → Gemini`.
     - **Foto e vídeo (visão)**: desligada por padrão (`CLOUDFLARE_VISION_ENABLED=true`) até passar `0/10` falsas aprovações. Enquanto isso, visão segue `Groq → Gemini`.
   - Extraia JSON mesmo quando vier entre ` ```json ... ``` `.
   - Cota grátis: `10.000 neurons/dia`; some `usage.neurons` no banco (`cloudflare_daily_neurons`) e pare em **`9.500`** até **`00:00 UTC`**.
   - **Reserve `6.000 neurons/dia` para foto e vídeo** (textos e traduções param em `3.500`).
   - **HTTP `429` da Cloudflare**: só bloqueie até `00:00 UTC` quando o erro indicar esgotamento da **cota diária/neurons**; nos demais casos (limite por minuto), respeite `retry-after` ou aguarde `60s`.
   - **Prazo único compartilhado**: passe `deadlineMs` entre as 3 IAs e reserve tempo explícito para o fallback no Gemini caber nos `60s` da função.

4. **Observabilidade no painel**:
   - Registre erros de IA (modelo, status e fallback — sem chaves) e exiba no Admin as chamadas diárias de **Groq**, **Cloudflare** e **Gemini**, neurons usados e cooldowns ativos (`/api/admin/ai-stats`).

## Deduplicação Permanente de Notícias e Fotos Repetidas

1. **Impressão visual (`dHash 16×16 = 256 bits`, `sharp`)**:
   - Salva em `news_articles.image_hash` (64 chars hex) ao importar RSS e no reparo periódico.
   - Mesma foto = distância Hamming **`<= 10` bits** (mesmo se forem arquivos/URLs diferentes).
   - Artes padrão (COR-Rio, logos, `og-default.png`, placeholders) **não** valem como prova de repetição.
   - Erro ao ler a imagem nunca bloqueia a importação.

2. **Mesma notícia (últimas 48h, inclusive entre fontes diferentes)**:
   - Candidatas: mesma foto (`<= 10` bits) OU títulos parecidos (`>= 0,28` Jaccard, ou número distintivo em comum).
   - Confirmação obrigatória pela IA de texto na ordem **`Groq → Cloudflare → Gemini`**: *"É o mesmo fato, sem novidade relevante? sim/não"*. Veredito salvo em `news_dedupe_verdicts` (nunca pergunta duas vezes).
   - **Nunca decida só por palavras em comum**; se a IA falhar, **fail-open** (não esconde nada, tenta na próxima rodada).
   - Desdobramento com fato novo (mortes confirmadas, decreto, resultado) **não** é repetição.

3. **Exibição e URLs**:
   - Mesma notícia: mantém a primeira publicada (**Redação `is_manual` nunca é escondida por outro site**). Marca a outra com `duplicate_of_id` (sem apagar).
   - Escondida de todas as listas, busca, sitemap, RSS e paginação (`WHERE duplicate_of_id IS NULL`). Link antigo faz **`301`** para a principal.
   - Notícias **diferentes** com a **mesma foto**: ambas continuam no ar com a foto original, mas **nunca** na mesma página, bloco da home ou "relacionadas" (`separateSamePhotoCards`).

## Fotos de Alta Resolução e Cartazes Verticais (RSS)

1. **Versão grande obrigatória**:
   - Blogger/Blogspot (Agenda Cultural): troque `/s72-.../` por `/s1600/` (se > 1 MB, use `/s1024/` com largura ≥ 1000px).
   - BBC (`ichef.bbci.co.uk`): troque `/ace/ws/240/` por `/ace/ws/1024/`.
   - Priorize `media:content` antes de `media:thumbnail`; se pequena, busque `og:image` da página original.

2. **Medição real com `sharp` antes de salvar**:
   - Mínimo **`600px`** de largura. Entre **`500` e `599px`**, só aceita se não houver maior. Abaixo de **`500px`**, recusa e busca na página original.
   - **Proibido** emoji (`s.w.org/images/core/emoji`), ícone, logo, avatar e pixel.
   - Nunca use foto de banco em matéria de outro site. Falha de rede **nunca** apaga foto boa já salva.

3. **Cartaz em pé (shows e eventos)**:
   - Em `NewsCard`, fotos verticais (`naturalHeight > naturalWidth * 1.1`) exibem o cartaz inteiro (`object-contain`) sobre fundo desfocado da própria imagem, sem alterar a altura do card.

## Qualidade e Checagem de Tipos

1. **Zero erros de TypeScript antes de publicar**:
   - Antes de qualquer commit/deploy, rode **`npm run check`** (`tsc --noEmit` com `target: "ES2022"` e `api/**/*` incluído no `tsconfig.json`).
   - O resultado deve ser obrigatoriamente **0 erros** (`exit 0`). Nunca aceite "erros pré-existentes" nem use `@ts-ignore` para mascarar erros.
