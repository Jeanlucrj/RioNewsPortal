import React from "react";
import type { PhotoCredit } from "@shared/schema";

export function PhotoCreditCaption({
  credit,
  className = "",
}: {
  credit?: PhotoCredit | null;
  className?: string;
}) {
  if (!credit || !credit.author || !credit.source) return null;

  const isBrandArt = credit.source === "Olá Carioca";
  const prefix = isBrandArt ? "Arte: " : credit.isArchive ? "Foto de arquivo · " : "Foto: ";

  return (
    <figcaption
      data-testid="text-photo-credit"
      className={`mt-2 px-1 text-[11px] sm:text-xs leading-snug text-muted-foreground break-words ${className}`}
    >
      <span>
        {prefix}
        {credit.sourceUrl && !isBrandArt ? (
          <a
            href={credit.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            {credit.author}/{credit.source}
          </a>
        ) : isBrandArt ? (
          credit.source
        ) : (
          `${credit.author}/${credit.source}`
        )}
      </span>
      {credit.source === "Wikimedia Commons" && credit.license && (
        <span>
          {" · "}
          {credit.licenseUrl ? (
            <a
              href={credit.licenseUrl}
              target="_blank"
              rel="noopener noreferrer license"
              data-testid="link-photo-license"
              className="underline hover:text-foreground"
            >
              {credit.license}
            </a>
          ) : (
            <span>{credit.license}</span>
          )}
        </span>
      )}
    </figcaption>
  );
}
