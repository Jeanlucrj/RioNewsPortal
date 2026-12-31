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

3. **Trocar vídeo por vídeo (Pexels e Pixabay)**:
   - Quando um vídeo estiver errado ou quebrado, substitua por outro vídeo do mesmo assunto (pelo menos **6 buscas diferentes** em inglês e português, da mais específica para a mais ampla).
   - Só mantenha foto em movimento (`[foto-temporaria]`) se nenhuma busca trouxer vídeo aprovado. Nesse caso, tente novamente **todos os dias por 7 dias**.
   - Nunca repita o mesmo vídeo ou a mesma foto em duas matérias.

4. **Conferência obrigatória por IA com visão (nota mínima 8/10)**:
   - Antes de salvar qualquer foto ou vídeo, envie a **foto** ou **3 quadros do vídeo** (início, meio e fim, via `video_pictures` do Pexels quando disponíveis) junto com o título e o lead.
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
