export function isGenericShareImage(url: string): boolean {
  return /\/(?:preview[-_]share(?:[-_]min)?|default[-_]background)\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(url);
}

// Live match pages use the same social preview even after highlights are available.
export function geMatchImage(url: string, html: string): string | undefined {
  if (!/^https:\/\/ge\.globo\.com\/[^?#]*\/jogo\//i.test(url)) return undefined;
  return html.match(/\bimmersionAreaBackground\s*:\s*["'](https:\/\/s\d+\.video\.glbimg\.com\/x(?:720|1080)\/\d+\.jpg)["']/i)?.[1];
}
