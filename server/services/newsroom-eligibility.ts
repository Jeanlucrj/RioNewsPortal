type Publication = {
  isManual?: boolean;
  isDraft?: boolean;
  source: string;
  publishedAt: Date | string;
};

export function publishedByNewsroom(article: Publication) {
  return article.isManual === true && !article.isDraft && article.source === "Olá Carioca"
    && new Date(article.publishedAt).getTime() <= Date.now();
}
