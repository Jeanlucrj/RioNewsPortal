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
