# Regras do Projeto — Olá Carioca (`RioNewsPortal`)

## Mídia da Redação (Fotos e Vídeos) — 100% Automático

1. **Trocar vídeo por vídeo**: quando um vídeo estiver errado ou quebrado, ele deve ser substituído por outro vídeo do mesmo assunto. Não troque diretamente por foto.
   - Execute pelo menos **6 buscas diferentes** por matéria, no **Pexels e Pixabay**, em **inglês e português**, da mais específica para a mais ampla, sempre dentro do assunto principal do título.
   - Só mantenha a foto em movimento (`[foto-temporaria]`) se nenhuma busca trouxer vídeo aprovado. Nesse caso, tente novamente **todos os dias por 7 dias**.
   - Só remova o vídeo antigo quando o novo vídeo estiver aprovado ou quando todas as buscas terminarem sem resultado.

2. **Conferência obrigatória por IA com visão (nota mínima 8/10)**:
   - Antes de salvar qualquer foto ou vídeo, envie a **foto** ou **3 quadros do vídeo** (início, meio e fim, via `video_pictures` do Pexels quando disponíveis) junto com o título e o lead.
   - A IA responde: o que aparece (`description`), se mostra o assunto (`matchesSubject`), se o lugar não contradiz a notícia (`placeOk`) e nota de 0 a 10 (`score`).
   - Aprove **somente** com `matchesSubject === true`, `placeOk === true` e `score >= 8`.
   - Reprove sempre: outro assunto, outro esporte (ex.: futebol em basquete), outro país ou cidade reconhecível, placa/letreiro em inglês em matéria do Brasil, viatura estrangeira ou pessoas que pareçam ser os protagonistas reais da notícia.
   - **Nada é salvo sem passar pela conferência visual** (fail-closed: se a IA falhar, recusa). Vale para publicação automática, painel e troca de mídia.

3. **Sem reservas genéricas fora do contexto**:
   - `SAFE_THEMATIC_RULES` desativado em `server/services/stock-video-service.ts` — palavras como "Copacabana" ou "Réveillon" nunca colocam praia em notícia de trânsito, segurança ou corrida.
   - Reservas `"city skyline dusk"` e vistas genéricas do Rio removidas de `server/services/ai-editorial-service.ts`. A busca sempre segue o fato principal do título.
   - Matérias de **Niterói** nunca podem usar cartão-postal do Rio (Cristo Redentor, Pão de Açúcar, Copacabana, Ipanema, Corcovado, Arcos da Lapa).
   - Nunca salve links expirantes `pixabay.com/get/*` (use apenas Pexels para fotos de capa).
   - Nunca repita o mesmo vídeo ou a mesma foto em duas matérias.

4. **Publicação contínua sem travar**:
   - Se nenhuma foto for aprovada, publique imediatamente com a arte neutra do Olá Carioca (`https://olacarioca.com.br/og-default.png`) e tente encontrar uma foto melhor automaticamente na próxima rodada. A matéria nunca fica parada por causa de foto.

5. **Conferência diária automática (últimos 7 dias)**:
   - Uma vez por dia, confira matérias da Redação dos últimos 7 dias e troque automaticamente o que não abre ou estiver pendente/reprovado (vídeo por vídeo, foto por foto).
   - Não refaça a conferência do que já foi aprovado pela visão e continua abrindo normalmente.

6. **Preservação editorial**:
   - Correções de mídia nunca alteram título, texto, data de publicação ou slug/URL das matérias.
   - Sempre salve backup da foto e do vídeo antigos antes de substituições em lote.
