import { useCallback, useEffect, useMemo, useState } from "react";
import { BenchView } from "./components/BenchView";
import { BranchView } from "./components/BranchView";
import { ChampionPicker } from "./components/ChampionPicker";
import { comfortLookup } from "./components/comfort";
import { counterQueue } from "./components/CounterQueue";
import { DraftBoard } from "./components/DraftBoard";
import { disclaimerLine, Footer } from "./components/Footer";
import { Alert, Branch, Close, Flag, Undo } from "./components/Icons";
import { LockRibbon } from "./components/LockRibbon";
import { MacroDrawer } from "./components/MacroDrawer";
import { MobilePrep } from "./components/MobilePrep";
import { PinchRail } from "./components/PinchRail";
import { PrepBrief } from "./components/PrepBrief";
import { ReceiptDrawer } from "./components/ReceiptDrawer";
import { StressMatrix } from "./components/StressMatrix";
import { TopBar } from "./components/TopBar";
import { current, teamOnSide } from "./domain";
import { type RuleBanner, useWarRoom, type WarRoom } from "./useWarRoom";

function useMedia(query: string): boolean {
  const [hit, setHit] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setHit(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return hit;
}

export function App() {
  const room = useWarRoom();
  const mobile = useMedia("(max-width: 760px)");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [brief, setBrief] = useState(false);
  const [copied, setCopied] = useState(false);
  const [self, setSelf] = useState(false);

  const copySnapshot = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      // Clipboard can be blocked (insecure origin, headless); the URL bar already holds the snapshot.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  }, []);

  if (room.error) return <Fatal message={room.error} />;
  if (!room.snap || !room.state || !room.meta) return <Skeleton mobile={mobile} />;

  const common = { room, self, setSelf, onReceipt: setReceipt, onBrief: () => setBrief(true), onCopy: copySnapshot, copied };
  return (
    <div className={`app ${mobile ? "app--mobile" : ""}`} data-session={room.sessionId ?? undefined}>
      {mobile ? <MobilePrep {...common} /> : <Desktop {...common} />}
      {!mobile && <Footer meta={room.meta} docked />}
      {receipt && <ReceiptDrawer seriesId={receipt} onClose={() => setReceipt(null)} />}
      {brief && (
        <PrepBrief
          ourId={room.snap.team}
          oppId={room.snap.opp}
          bestOf={room.state.best_of}
          compare={room.compare}
          active={room.snap.branch}
          copied={copied}
          disclaimer={disclaimerLine(room.meta)}
          onCopy={copySnapshot}
          onClose={() => setBrief(false)}
        />
      )}
    </div>
  );
}

export interface ViewProps {
  room: WarRoom;
  self: boolean;
  setSelf: (v: boolean) => void;
  onReceipt: (id: string) => void;
  onBrief: () => void;
  onCopy: () => void;
  copied: boolean;
}

function Desktop({ room, self, setSelf, onReceipt, onBrief, onCopy }: ViewProps) {
  const { snap, state, meta, scout, rec, compare, actions, busy, banner } = room;
  const comfort = useMemo(() => comfortLookup(scout ? [scout.ours, scout.opp] : []), [scout]);
  if (!snap || !state || !meta) return null;
  const g = current(state);
  const ourName = (state.team_a.id === snap.team ? state.team_a : state.team_b).name;
  const oppName = (state.team_a.id === snap.opp ? state.team_a : state.team_b).name;
  const suggested = new Set(rec?.recommendations.map((r) => r.champion) ?? []);

  return (
    <>
      <TopBar room={room} onBrief={onBrief} />
      <LockRibbon state={state} roles={meta.champion_roles} onTry={actions.apply} />
      {snap.view === "bench" && (
        <main className="main main--single">
          <BenchView />
        </main>
      )}
      {snap.view === "branch" && scout && (
        <main className="main main--single">
          <BranchView
            compare={compare}
            active={snap.branch}
            ourId={snap.team}
            oppId={snap.opp}
            oppMacro={scout.oppMacro.macro_receipt}
            oppMatrix={scout.opp.series_pool_stress_matrix}
            roles={meta.champion_roles}
            busy={busy}
            onFork={actions.forkPlanB}
            onBranch={actions.setBranch}
            onBack={() => actions.setView("warroom")}
            onReceipt={onReceipt}
            onCopy={onCopy}
            onBrief={onBrief}
          />
        </main>
      )}
      {snap.view === "warroom" && (
        <main className="main main--warroom">
          <div className="col-left">
            {scout ? (
              <StressMatrix
                matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
                state={state}
                teamName={self ? ourName : oppName}
                squeeze={rec?.pool_squeeze[self ? snap.team : snap.opp] ?? compare[snap.branch]?.pool_squeeze[self ? snap.team : snap.opp]}
                self={self}
                oppName={oppName}
                ourName={ourName}
                onToggle={setSelf}
              />
            ) : (
              <div className="skeleton" style={{ height: 172 }} />
            )}
            {banner && <RuleBannerView banner={banner} onClose={actions.dismissBanner} />}
            <DraftBoard state={state} comfort={comfort} roles={meta.champion_roles} ourId={snap.team} />
            <BoardControls room={room} />
            <PinchRail
              rec={rec}
              actingName={rec ? teamOnSide(state, g, rec.acting_side).name : ""}
              oppName={rec ? teamOnSide(state, g, rec.acting_side === "blue" ? "red" : "blue").name : ""}
              roles={meta.champion_roles}
              busy={busy}
              onApply={actions.apply}
            />
            <ChampionPicker
              champions={meta.champions}
              roles={meta.champion_roles}
              state={state}
              suggested={suggested}
              busy={busy}
              onPick={actions.apply}
            />
          </div>
          <div className="col-right">
            {scout ? (
              <MacroDrawer
                teamName={self ? ourName : oppName}
                macro={(self ? scout.oursMacro : scout.oppMacro).macro_receipt}
                matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
                queue={counterQueue(scout.opp.series_pool_stress_matrix, scout.ours.series_pool_stress_matrix, state)}
                gameNumber={g.game_number}
                queueKind={state.next_slot?.kind ?? null}
                busy={busy}
                onReceipt={onReceipt}
                onQueue={actions.apply}
              />
            ) : (
              <div className="skeleton" style={{ height: 720 }} />
            )}
          </div>
        </main>
      )}
    </>
  );
}

export function BoardControls({ room }: { room: WarRoom }) {
  const { snap, state, actions, busy, compare } = room;
  if (!snap || !state) return null;
  const g = current(state);
  const complete = g.actions.length === 20;
  return (
    <div className="controls" data-testid="board-controls">
      <div className="seg seg--sm plan-toggle" role="tablist" aria-label="Plan">
        {(["A", "B"] as const).map((b) => (
          <button
            key={b}
            className={snap.branch === b ? "on" : ""}
            data-testid={`branch-${b}`}
            disabled={busy || (b === "B" && !compare.B)}
            onClick={() => actions.setBranch(b)}
          >
            Plan {b}
          </button>
        ))}
      </div>
      <button className="btn btn--sm" data-testid="fork-plan-b" disabled={busy || !!compare.B} onClick={actions.forkPlanB}>
        <Branch size={14} /> {compare.B ? "Plan B ready" : "Fork Plan B here"}
      </button>
      <span className="controls__step mono muted">
        G{g.game_number} · step {Math.min(g.actions.length + 1, 20)}/20 · score{" "}
        {state.score[state.team_a.id]}-{state.score[state.team_b.id]}
      </span>
      <button className="btn btn--sm" data-testid="undo" disabled={busy || !g.actions.length} onClick={actions.undo}>
        <Undo size={14} /> Undo
      </button>
      {complete && !state.finished
        ? ([g.blue_team, g.red_team] as const).map((id) => (
            <button key={id} className="btn btn--sm btn--primary" disabled={busy} onClick={() => actions.finishGame(id)}>
              <Flag size={14} /> {(state.team_a.id === id ? state.team_a : state.team_b).name} won · Next game
            </button>
          ))
        : (
          <button className="btn btn--sm" disabled title="Complete all 20 steps first">
            <Flag size={14} /> Finish Game, Next Game
          </button>
        )}
    </div>
  );
}

export function RuleBannerView({ banner, onClose }: { banner: RuleBanner; onClose: () => void }) {
  const text =
    banner.code === "fearless_locked"
      ? `Blocked by Fearless Rule: ${banner.champion} was locked in G${banner.game ?? "?"}`
      : banner.code === "already_banned"
        ? `${banner.champion} is already banned this game`
        : banner.code === "already_picked"
          ? `${banner.champion} is already picked this game`
          : `${banner.champion} rejected: ${banner.code}`;
  return (
    <div className="rule-banner" role="alert" data-testid="rule-banner" data-code={banner.code}>
      <Alert size={16} />
      <span>{text}</span>
      <span className="mono muted small" title={`HTTP 422 ${banner.code}: the action was not applied`}>
        FEARLESS RULE GUARD · BLOCKED
      </span>
      <button className="icon-btn" aria-label="Dismiss" onClick={onClose}>
        <Close size={14} />
      </button>
    </div>
  );
}

function Skeleton({ mobile }: { mobile: boolean }) {
  return (
    <div className="app app--loading" data-testid="loading">
      <div className="skeleton" style={{ height: 56 }} />
      <div className="skeleton" style={{ height: 44 }} />
      <div className={mobile ? "" : "main main--warroom"}>
        <div className="col-left">
          <div className="skeleton" style={{ height: 172 }} />
          <div className="skeleton" style={{ height: 330 }} />
        </div>
        {!mobile && <div className="col-right"><div className="skeleton" style={{ height: 560 }} /></div>}
      </div>
    </div>
  );
}

function Fatal({ message }: { message: string }) {
  return (
    <div className="fatal">
      <h1>FearlessRoom could not load its data</h1>
      <p className="mono">{message}</p>
      <p className="muted">Run `make etl`, `make bench` and `make serve`, then reload.</p>
    </div>
  );
}
