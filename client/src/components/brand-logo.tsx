interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showSubline?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: {
    emblem: "h-7 w-7",
    wordmark: "text-[17px]",
    subline: "text-[8px] tracking-[0.22em]",
    gap: "gap-2",
  },
  md: {
    emblem: "h-9 w-9",
    wordmark: "text-[20px] xl:text-[22px]",
    subline: "text-[8.5px] tracking-[0.25em]",
    gap: "gap-2.5",
  },
  lg: {
    emblem: "h-11 w-11",
    wordmark: "text-2xl sm:text-3xl",
    subline: "text-[10px] tracking-[0.28em]",
    gap: "gap-3",
  },
};

export function BrandLogo({
  size = "md",
  showSubline = true,
  className = "",
}: BrandLogoProps) {
  const s = SIZE_MAP[size];

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap shrink-0 select-none ${s.gap} ${className}`}
    >
      {/* Bespoke press crest: serif DC monogram + subtle crimson rule + Copacabana wave */}
      <svg
        viewBox="0 0 64 64"
        className={`${s.emblem} shrink-0`}
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="6"
          className="fill-foreground"
        />
        <rect
          x="6.5"
          y="6.5"
          width="51"
          height="51"
          rx="3"
          fill="none"
          className="stroke-background/25"
          strokeWidth="1.2"
        />
        <circle cx="51" cy="14" r="3.2" fill="#dc2626" />
        <text
          x="32"
          y="36"
          textAnchor="middle"
          fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
          fontWeight="900"
          fontSize="26"
          letterSpacing="-1.2"
          className="fill-background"
        >
          DC
        </text>
        <path
          d="M11 45 C17 40, 23 40, 29 45 S41 50, 47 45 S52 42, 53 43"
          fill="none"
          className="stroke-background"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M11 51 C17 46, 23 46, 29 51 S41 56, 47 51 S52 48, 53 49"
          fill="none"
          className="stroke-background/60"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>

      {/* Broadsheet newspaper masthead wordmark */}
      <span className="flex flex-col leading-none">
        <span
          className={`font-serif font-black tracking-[-0.025em] text-foreground ${s.wordmark}`}
        >
          Diário{" "}
          <span className="italic font-semibold text-foreground/80">do</span>{" "}
          Carioca
        </span>
        {showSubline && (
          <span className="mt-1 flex items-center gap-1.5">
            <span className="h-[1.5px] w-4 bg-red-600 shrink-0" />
            <span
              className={`font-sans font-bold uppercase text-muted-foreground leading-none ${s.subline}`}
            >
              Rio de Janeiro
            </span>
            <span className="h-[1px] flex-1 bg-border min-w-[10px]" />
          </span>
        )}
      </span>
    </span>
  );
}
