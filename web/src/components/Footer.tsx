import type { Meta } from "../types";

/** One-line data attribution and non-endorsement notice shown on every surface (desktop, phone, brief). */
export function disclaimerLine(meta: Meta): string {
  const m = meta.manifest;
  return (
    `Match data powered by GRID (${m.valid_series} valid pro series / ${m.total_valid_games.toLocaleString("en-US")} games ` +
    `from ${m.total_series_scanned} series) · Not endorsed by Riot Games, Cloud9, or JetBrains`
  );
}

/** Desktop: 28px bar docked to the bottom of the viewport; the full legal notice opens above it. */
export function Footer({ meta, docked = false }: { meta: Meta; docked?: boolean }) {
  return (
    <footer className={`footer ${docked ? "footer--docked" : ""}`} data-testid="footer">
      <span className="footer__line" data-testid="disclaimer">
        {disclaimerLine(meta)}
      </span>
      {docked ? (
        <details className="footer__more">
          <summary>Legal</summary>
          <p className="footer__pop">{meta.disclaimer}</p>
        </details>
      ) : (
        <span className="footer__legal">{meta.disclaimer}</span>
      )}
    </footer>
  );
}
