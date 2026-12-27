const rioDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

export function newsKey(article: { title: string; source: string; publishedAt: string | Date }): string {
  let title = article.title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Prefeitura e COR republicam o mesmo boletim com prefixo e data opcionais.
  // Preserve o dia da publicação para distinguir boletins de semanas diferentes.
  if (/^(Prefeitura do Rio|COR-Rio)/.test(article.source) &&
      /^(rio em )?calor \d+.*pontos de (hidratacao|resfriamento)/.test(title)) {
    title = title.replace(/^rio em /, "").replace(/\s*\(\d{1,2}\/\d{1,2}\/\d{4}\)\s*$/, "");
    title += " " + rioDay.format(new Date(article.publishedAt));
  }
  return title.replace(/[^a-z0-9]+/g, " ").trim();
}
