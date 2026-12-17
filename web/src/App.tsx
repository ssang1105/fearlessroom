import { useCallback, useEffect, useMemo, useState } from "react";
import { BenchView } from "./components/BenchView";
import { BranchView } from "./components/BranchView";
import { ChampionPicker } from "./components/ChampionPicker";
import { comfortLookup } from "./components/comfort";
import { counterQueue } from "./components/CounterQueue";
import { DraftBoard } from "./components/DraftBoard";
import { disclaimerLine, Footer } from "./components/Footer";
import { Alert, Branch, Close, Flag, Undo } from "./components/Icons";
import { MacroDrawer } from "./components/MacroDrawer";
import { MacroView } from "./components/MacroView";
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const comfort = useMemo(() => comfortLookup(scout ? [scout.ours, scout.opp] : []), [scout]);
  if (!snap || !state || !meta) return null;

  const g = current(state);
  const ourName = (state.team_a.id === snap.team ? state.team_a : state.team_b).name;
  const oppName = (state.team_a.id === snap.opp ? state.team_a : state.team_b).name;
  const suggested = new Set(rec?.recommendations.map((r) => r.champion) ?? []);
  const queue = scout ? counterQueue(scout.opp.series_pool_stress_matrix, scout.ours.series_pool_stress_matrix, state) : [];

  const targetTeamId = self ? snap.team : snap.opp;
  const targetSide = g.blue_team === targetTeamId ? "blue" : "red";

  return (
    <>
      <TopBar room={room} onBrief={onBrief} />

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

      {snap.view === "macro" && scout && (
        <main className="main main--macro">
          <MacroView
            teamName={self ? ourName : oppName}
            self={self}
            oppName={oppName}
            ourName={ourName}
            macro={(self ? scout.oursMacro : scout.oppMacro).macro_receipt}
            matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
            onToggle={setSelf}
            onReceipt={onReceipt}
            onBrief={onBrief}
            onBack={() => actions.setView("warroom")}
          />
        </main>
      )}

      {snap.view === "warroom" && (
        <main className="main main--warroom">
          {scout ? (
            <StressMatrix
              matrix={(self ? scout.ours : scout.opp).series_pool_stress_matrix}
              state={state}
              teamName={self ? ourName : oppName}
              squeeze={
                rec?.pool_squeeze[self ? snap.team : snap.opp] ??
                compare[snap.branch]?.pool_squeeze[self ? snap.team : snap.opp]
              }
              self={self}
              oppName={oppName}
              ourName={ourName}
              onToggle={setSelf}
            />
          ) : (
            <div className="skeleton" style={{ height: 142 }} />
          )}

          {banner && <RuleBannerView banner={banner} onClose={actions.dismissBanner} />}

          <div className="workspace">
            <div className="workspace__left">
              <PinchRail
                rec={rec}
                actingName={rec ? teamOnSide(state, g, rec.acting_side).name : ""}
                oppName={rec ? teamOnSide(state, g, rec.acting_side === "blue" ? "red" : "blue").name : ""}
                queue={queue}
                queueKind={state.next_slot?.kind ?? null}
                roles={meta.champion_roles}
                busy={busy}
                onApply={actions.apply}
                onOpenPicker={() => setPickerOpen(true)}
              />

              <DraftBoard
                state={state}
                comfort={comfort}
                roles={meta.champion_roles}
                ourId={snap.team}
                ourMatrix={scout?.ours.series_pool_stress_matrix}
                oppMatrix={scout?.opp.series_pool_stress_matrix}
                onTryLock={actions.apply}
                controls={<BoardControls room={room} />}
              />
            </div>

            {scout ? (
              <MacroDrawer
                teamName={self ? ourName : oppName}
                side={targetSide}
                macro={(self ? scout.oursMacro : scout.oppMacro).macro_receipt}
                onOpenMacro={() => actions.setView("macro")}
              />
            ) : (
              <div className="skeleton macro-rail-skel" />
            )}
          </div>

          <ChampionPicker
            open={pickerOpen}
            champions={meta.champions}
            roles={meta.champion_roles}
            state={state}
            suggested={suggested}
            busy={busy}
            onPick={actions.apply}
            onClose={() => setPickerOpen(false)}
          />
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
      <div className="controls__left">
        <div className="pill-seg pill-seg--sm plan-toggle" role="tablist" aria-label="Plan">
          {(["A", "B"] as const).map((b) => (
            <button
              key={b}
              type="button"
              role="tab"
              aria-selected={snap.branch === b}
              className={snap.branch === b ? "on" : ""}
              data-testid={`branch-${b}`}
              disabled={busy || (b === "B" && !compare.B)}
              onClick={() => actions.setBranch(b)}
            >
              Plan {b}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn-quiet btn-quiet--sm"
          data-testid="fork-plan-b"
          disabled={busy || !!compare.B}
          onClick={actions.forkPlanB}
        >
          <Branch size={14} />
          <span>{compare.B ? "Plan B ready" : "Fork Plan B here"}</span>
        </button>

        <button
          type="button"
          className="btn-quiet btn-quiet--sm"
          data-testid="undo"
          disabled={busy || !g.actions.length}
          onClick={actions.undo}
        >
          <Undo size={14} />
          <span>Undo</span>
        </button>

        {complete && !state.finished ? (
          ([g.blue_team, g.red_team] as const).map((id) => (
            <button
              key={id}
              type="button"
              className="btn-secondary btn-secondary--sm"
              data-testid={`finish-win-${id}`}
              disabled={busy}
              onClick={() => actions.finishGame(id)}
            >
              <Flag size={14} />
              <span>{(state.team_a.id === id ? state.team_a : state.team_b).name} won · Next game</span>
            </button>
          ))
        ) : (
          <button
            type="button"
            className="btn-quiet btn-quiet--sm"
            data-testid="finish-game-disabled"
            disabled
            title="Complete all 20 steps first"
          >
            <Flag size={14} />
            <span>Finish Game, Next Game</span>
          </button>
        )}
      </div>

      <span className="controls__step tabular">
        G{g.game_number} · step {Math.min(g.actions.length + 1, 20)}/20 · score{" "}
        {state.score[state.team_a.id]}-{state.score[state.team_b.id]}
      </span>
    </div>
  );
}

export function RuleBannerView({ banner, onClose }: { banner: RuleBanner; onClose: () => void }) {
  const text =
    banner.code === "fearless_locked"
      ? `Locked in Game ${banner.game ?? "?"} (Fearless Draft Rule): ${banner.champion} cannot be picked or banned again`
      : banner.code === "already_banned"
        ? `${banner.champion} is already banned this game`
        : banner.code === "already_picked"
          ? `${banner.champion} is already picked this game`
          : `${banner.champion} rejected: ${banner.code}`;

  return (
    <div className="rule-toast" role="alert" data-testid="rule-banner" data-code={banner.code}>
      <Alert size={16} />
      <span>{text}</span>
      <button type="button" className="icon-btn icon-btn--xs" aria-label="Dismiss" onClick={onClose}>
        <Close size={14} />
      </button>
    </div>
  );
}

function Skeleton({ mobile }: { mobile: boolean }) {
  return (
    <div className="app app--loading" data-testid="loading">
      <div className="skeleton" style={{ height: 56 }} />
      <div className={mobile ? "m-body" : "main main--warroom"}>
        <div className="skeleton" style={{ height: 112 }} />
        <div className="skeleton" style={{ height: 420 }} />
      </div>
    </div>
  );
}

function Fatal({ message }: { message: string }) {
  return (
    <div className="fatal">
      <h1>FearlessRoom could not load its data</h1>
      <p className="font-id">{message}</p>
      <p className="t-secondary">Run make etl, make bench and make serve, then reload.</p>
    </div>
  );
}
