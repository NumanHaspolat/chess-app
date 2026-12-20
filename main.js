import { onLangChange } from "./src/i18n.js";
import { initNavGroups } from "./src/nav-groups.js";
import { saveGameAnalysis } from "./stats.js";
import { initOnline } from "./online.js";
import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm";
import { createPieceEl, preloadPieces } from "./src/pieces.js";
import { Repertoire } from "./src/repertoire.js";
import { Library } from "./src/library.js";
import { judgeMove, pickReply, lineEnded, parseUci } from "./src/drill.js";
import { importPgn } from "./src/pgn.js";
import { splitGames } from "./src/pgn.js";
import { OpeningBook } from "./src/openings.js";
import { loadOpening } from "./src/opening-trainer.js";
import { EnginePool } from "./src/engine-pool.js";
import { srsRecord, pickReplySRS, srsSummary, resetSrs } from "./src/srs.js";
import { initArrows } from "./src/arrows.js";
import { initAccountUi } from "./src/account-ui.js";
import { track, initProgress } from "./src/progress.js";
import {
  initExtras,
  renderHomeExtras,
  renderProfileHero,
} from "./src/extras.js";
import {
  openingFamily,
  phaseOf,
  summarizeResults,
  summarizeMoves,
  buildAdvice,
} from "./src/profile.js";
import { BotEngine, BOT_LEVELS } from "./src/bot.js";
import { BOT_BOOK } from "./src/bot-book.js";
import { PUZZLE_OPENINGS } from "./src/puzzle-openings.js";
import { buildRoadmap, masteryDots } from "./roadmap.js";
import "./card-fx.js";
import { checkMastery, progressOf } from "./mastery.js";
import { initHelp, setHelpPage } from "./help.js";
import { initPopupClose } from "./popup-x.js";
import { toast } from "./src/toast.js";
import { initPerfMode, isLite } from "./perf-lite.js";
import {
  initPolish,
  initMistakeNav,
  checkStreakMilestone,
  renderStreakWarning,
  emptyState,
} from "./polish.js";
import { initLeaderboard, lbPush, refreshLeaderboard } from "./leaderboard.js";
import {
  initStudyReview,
  renderStudyReview,
  renderHomeReview,
} from "./study-review.js";
import {
  openingProgress,
  recordLearn,
  recordTrain,
  recordPly,
  getVariationProgress,
  openingMastery,
  troubleSpots,
  averageAccuracy,
} from "./src/opening-progress.js";
import { addToday, dailySummary, getGoal, setGoal } from "./src/daily.js";
import { downloadBackup, restoreBackup } from "./src/backup.js";
import {
  reviewCacheKey,
  loadCachedReview,
  saveCachedReview,
} from "./src/eval-cache.js";
import {
  settings,
  saveSettings,
  applyAppearance,
  THEMES,
  BOARD_THEMES,
  currentBoardColors,
  animMs,
  animTransition,
  pickPromotion,
  isPromotionMove,
  playSound as rawPlaySound,
  effectiveVolume,
  ENGINE_DEPTH_DEFAULT,
  reviewDepth,
  updateBgmState,
} from "./src/settings.js";
import {
  PIECE_VAL,
  winPercent,
  moveAccuracy,
  combineAccuracy,
  volatilityWeights,
  pvMaterialSwing,
  persistentDeficit,
  staticSacrifice,
  classifyMove,
  BRILLIANT_CFG,
  assessBrilliant,
  sacrificeProfile,
  leavesPieceEnPrise,
} from "./src/review.js";

const game = new Chess();
const repertoireGame = new Chess();
const drillGame = new Chess();

let repOrientation = "w";
let repSelectedSquare = null;
let repLegalMoves = [];
let repViewPly = null; // the real game (always the full move history)

preloadPieces();

const FILES = "abcdefgh";
const DRAG_THRESHOLD = 4; // pixels before a press becomes a drag
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const DISPLAY_ORDER = ["q", "r", "b", "n", "p"];

const boardEl = document.getElementById("board");
const analyseBoardEl = document.getElementById("analyse-board");
const analyseGame = new Chess();
let analyseOrientation = "w";
let analyseDrag = null;
let analyseHoverSquare = null;

const ANALYSE_DRAG_THRESHOLD = 6;
const statusEl = document.getElementById("status");
const repEvaluationBarEl = document.getElementById("rep-evaluation-bar");
const repEvaluationWhiteEl = document.getElementById("rep-evaluation-white");
const repEvaluationBlackEl = document.getElementById("rep-evaluation-black");
const repEvaluationScoreEl = document.getElementById("rep-evaluation-score");
const evaluationBarEl = document.getElementById("evaluation-bar");
const evaluationWhiteEl = document.getElementById("evaluation-white");
const evaluationBlackEl = document.getElementById("evaluation-black");
const evaluationScoreEl = document.getElementById("evaluation-score");
const movesEl = document.getElementById("moves");
const analysisPanel = document.getElementById("analysis-panel");
const analysisStatusEl = document.getElementById("analysis-status");
const analysisLinesEl = document.getElementById("analysis-lines");
const analyseAnalysisLinesEl = document.getElementById(
  "analyse-analysis-lines",
);

const analyseAnalysisStatusEl = document.getElementById(
  "analyse-analysis-status",
);
const stripTopEl = document.getElementById("strip-top");
const stripBottomEl = document.getElementById("strip-bottom");
const repStripTopEl = document.getElementById("rep-strip-top");
const repStripBottomEl = document.getElementById("rep-strip-bottom");
const openingEl = document.getElementById("opening");
const pgnFileEl = document.getElementById("pgn-file");
const importRepBtnEl = document.getElementById("btn-import-rep");
const analysePgnFileEl = document.getElementById("pgn-upload");
import {
  captureBurst,
  brilliantFx,
  lastMoveTarget,
  visibleBoard,
} from "./src/fx.js";

// Sound + matching visual effect (capture burst / brilliant celebration).
let fxMuted = false;
function playSound(name, volume) {
  rawPlaySound(name, volume);
  if (fxMuted) return;
  if (name === "capture") {
    setTimeout(() => {
      const board = visibleBoard();
      const square = lastMoveTarget(board);
      if (square) captureBurst(square);
    }, 70);
  } else if (name === "brilliant") {
    setTimeout(() => {
      const board = document.getElementById("analyse-board");
      brilliantFx(board, lastMoveTarget(board));
    }, 180);
  }
}

try {
  initProgress();
  initAccountUi();
} catch (e) {
  console.warn("[account] init failed", e);
}

const analyseGamesListEl = document.getElementById("analyse-games-list");
const analyseGamesStatusEl = document.getElementById("analyse-games-status");
const drillBtnEl = document.getElementById("btn-drill");
const drillActionEl = document.getElementById("btn-drill-action");
const undoBtnEl = document.getElementById("btn-undo");
const repInfoEl = document.getElementById("rep-info");
const repNoticeEl = document.getElementById("rep-notice");
const repTurnEl = document.getElementById("rep-turn");
const repCommentEl = document.getElementById("rep-comment");
const drillCompleteOverlay = document.getElementById("drill-complete-overlay");
const drillCompleteStats = document.getElementById("drill-complete-stats");
const drillContinueBtn = document.getElementById("btn-drill-continue");
const drillStopBtn = document.getElementById("btn-drill-stop");
const repBoardEl = document.getElementById("rep-board");
const repMovesEl = document.getElementById("rep-moves");
const repStatusEl = document.getElementById("rep-move-status");
const repBackBtn = document.getElementById("rep-back");
const repNextEl = document.getElementById("rep-next-info");
const repOpeningEl = document.getElementById("rep-opening");
const repResetBtn = document.getElementById("rep-reset");
const repFlipBtn = document.getElementById("rep-flip");
const learnCompleteStats = document.getElementById("learn-complete-stats");
const puzzleBoardEl = document.getElementById("puzzle-board");
const puzzleMovesEl = document.getElementById("puzzle-moves");
const puzzleStatusEl = document.getElementById("puzzle-status");
const puzzleRatingEl = document.getElementById("puzzle-rating");
const puzzleHistoryGrid = document.getElementById("puzzle-history-grid");

const puzzleGame = new Chess();

let orientation = "w";
let selectedSquare = null;
let legalMoves = [];
let drillHintSquares = [];

let drag = null;
let hoverSquare = null;
let repSuppressClick = false;
let repDrag = null;
let repHoverSquare = null;
let drillMistakeTimer = null;
let drillCompleteTimer = null;
let learnCompleteTimer = null;
const botEngine = new BotEngine();
// Load the bot engine in the background so the first bot move is instant.
setTimeout(() => botEngine.warmUp(), 2000);
let bot = null; // { elo, humanColor, openingId, token, thinking, over }
let botPageOpen = false;
let online = null; // online play (online.js)
const onlineOn = () => !!online?.onPage();
let botSavedPlay = null;
let viewPly = null;
let view = game;
let learnHintMove = null;
let trainMode = false;
let trainHintShown = false;
let trainHintSquares = [];
let trainMistakeTimer = null;
let trainOpponentTimer = null;
let trainPhase = "your-move";
let puzzlePremQ = { id: -1, list: [] };
let puzzleOppWaitId = -1;
let trainMistakeCount = 0;
let trainCorrectMoves = 0;
let trainTotalMistakes = 0;
let trainCorrectSquares = [];
let trainCorrectTimer = null;
let openingFilter = "all";
let analysisFen = null;
let analyseGames = [];
let analyseHistory = [];
let analyseSelectedSquare = null;
let analyseLegalMoves = [];
let analyseCurrentPly = 0;

// Değerlendirme grafiği durumu (erken tanımlı: goToAnalysePly başlangıçta çağrılabilir)
let analyseEvalSeries = null; // her pozisyon için beyazın kazanma yüzdesi
let analyseGraphClasses = [];
let analysePgnMeta = { white: "", black: "" };
let analyseClocks = { base: null, list: [] }; // seconds: starting time and time left after each ply

const GRAPH_W = 300;
const GRAPH_H = 80;

let currentPuzzle = null;
let puzzlePlayerColor = "w";
let puzzleOrientation = "w";
let puzzleSolutionIndex = 0;
let puzzleHintStep = 0;
let puzzleSelectedSquare = null;
let puzzleLegalMoves = [];
let puzzleDrag = null;
let puzzleHoverSquare = null;
let puzzleHintUsedInCurrent = false;
let puzzleViewPly = null;
let puzzleHistoryList = [];

let puzzleRating = Number(
  localStorage.getItem("azurite-puzzle-rating") || 1500,
);
let puzzleHistory = JSON.parse(
  localStorage.getItem("azurite-puzzle-history") || "[]",
);

function formatAnalysisLine(line) {
  const analysisGame = new Chess(line.fen || analysisFen);
  const sanMoves = [];

  for (const uci of line.pv.slice(0, 4)) {
    try {
      const move = analysisGame.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4] || "q",
      });

      if (!move) break;

      sanMoves.push(move.san);
    } catch {
      break;
    }
  }

  return {
    score: line.scoreText,
    firstMove: sanMoves[0] || "—",
    continuation: sanMoves.slice(1).join(" "),
    uci: line.pv[0],
  };
}

function renderAnalysisLines(lines) {
  analysisLinesEl.classList.remove("stale");
  analysisLinesEl.innerHTML = "";

  if (!lines.length) {
    analysisStatusEl.textContent = "Analyzing...";
    analysisLinesEl.textContent = "Waiting for engine evaluation...";
    return;
  }

  analysisStatusEl.textContent = `Stockfish · Depth ${Math.max(...lines.map((line) => line.depth))}`;

  lines.forEach((line, index) => {
    const formatted = formatAnalysisLine(line);

    const row = document.createElement("button");
    row.type = "button";
    row.className = "analysis-line";
    row.title = "Play this first move";

    const rank = document.createElement("span");
    rank.className = "analysis-rank";
    rank.textContent = `#${index + 1}`;

    const score = document.createElement("strong");
    score.className = "analysis-score";
    score.textContent = formatted.score || "—";

    const move = document.createElement("strong");
    move.className = "analysis-best-move";
    move.textContent = formatted.firstMove;

    const continuation = document.createElement("span");
    continuation.className = "analysis-continuation";
    continuation.textContent = formatted.continuation;

    row.append(rank, score, move, continuation);

    row.addEventListener("click", () => {
      if (!formatted.uci || lesson || trainMode || drill) return;

      const from = formatted.uci.slice(0, 2);
      const to = formatted.uci.slice(2, 4);
      const promotion = formatted.uci[4] || "q";

      playMove(from, to, promotion, false, true);
    });

    analysisLinesEl.appendChild(row);
  });
  syncAnalysisArrows();
}

function renderAnalyseAnalysisLines(lines) {
  if (!analyseAnalysisLinesEl) return;

  analyseAnalysisLinesEl.classList.remove("stale");
  analyseAnalysisLinesEl.innerHTML = "";

  if (!lines.length) {
    if (analyseAnalysisStatusEl) {
      analyseAnalysisStatusEl.textContent = "Analyzing...";
    }
    return;
  }

  if (analyseAnalysisStatusEl) {
    analyseAnalysisStatusEl.textContent = `Stockfish · Depth ${Math.max(...lines.map((line) => line.depth))}`;
  }

  lines.forEach((line, index) => {
    const formatted = formatAnalysisLine(line);

    const row = document.createElement("button");
    row.type = "button";
    row.className = "analysis-line";
    row.title = "Play this first move";

    const rank = document.createElement("span");
    rank.className = "analysis-rank";
    rank.textContent = `#${index + 1}`;

    const score = document.createElement("strong");
    score.className = "analysis-score";
    score.textContent = formatted.score || "—";

    const move = document.createElement("strong");
    move.className = "analysis-best-move";
    move.textContent = formatted.firstMove;

    const continuation = document.createElement("span");
    continuation.className = "analysis-continuation";
    continuation.textContent = formatted.continuation;

    row.append(rank, score, move, continuation);

    row.addEventListener("click", () => {
      if (!formatted.uci) return;

      const from = formatted.uci.slice(0, 2);
      const to = formatted.uci.slice(2, 4);
      const promotion = formatted.uci[4] || "q";

      makeAnalyseMove(from, to, promotion);
    });

    analyseAnalysisLinesEl.appendChild(row);
  });
  syncAnalysisArrows();
}

let favoriteOpenings = new Set(
  JSON.parse(localStorage.getItem("azurite-favorites") || "[]"),
);

function renderDrillCompleteOverlay() {
  if (!drillCompleteOverlay) return;

  const completed = !!drill && drill.phase === "complete";
  drillCompleteOverlay.hidden = !completed;

  if (completed && !drill.xpAwarded) {
    drill.xpAwarded = true;
    track("drill", { mistakes: drill.mistakes ?? 0 });
  }

  if (completed) {
    const correct = drill.correctMoves ?? 0;
    const mistakes = drill.mistakes ?? 0;
    const total = correct + mistakes;
    const accuracy =
      total > 0
        ? Math.max(0, Math.min(100, Math.round((correct / total) * 100)))
        : 100;

    drillCompleteStats.innerHTML = `
      <div class="analyse-accuracy" style="margin-bottom: 5px;">
        <strong style="font-size: 1.4rem; color: var(--accent);">${accuracy}%</strong>
        <span>Drill Accuracy</span>
      </div>
      <div style="display: flex; justify-content: space-around; gap: 10px; font-size: 0.85rem; color: var(--text-muted);">
        <div>Correct: <strong style="color: #7fd35a;">${correct}</strong></div>
        <div>Mistakes: <strong style="color: #ca3431;">${mistakes}</strong></div>
      </div>
    `;
  }
}

function renderLearnTrainCompleteStats() {
  if (!learnCompleteStats) return;

  const correct = trainCorrectMoves;
  const mistakes = trainTotalMistakes;
  const total = correct + mistakes;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 100;

  learnCompleteStats.innerHTML = `
    Accuracy: <span class="drill-accuracy">${accuracy}%</span>
    · Mistakes: <span class="drill-mistakes">${mistakes}</span>
  `;
}

let promoteSoundTimer = null;

export function playPromoteSound() {
  clearTimeout(promoteSoundTimer);

  promoteSoundTimer = setTimeout(() => {
    const audio = new Audio("./assets/audio/promote.wav");
    audio.volume = 0.6 * effectiveVolume();

    audio.play().catch((error) => {
      console.warn("Promote sound could not play:", error);
    });
  }, 500);
}

function squareName(row, col) {
  if (orientation === "w") {
    return FILES[col] + (8 - row);
  }
  return FILES[7 - col] + (row + 1);
}

function squareFromPoint(x, y) {
  const rect = boardEl.getBoundingClientRect();
  const size = rect.width / 8;
  const col = Math.floor((x - rect.left) / size);
  const row = Math.floor((y - rect.top) / size);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  return squareName(row, col);
}

function repSquareFromPoint(x, y) {
  const rect = repBoardEl.getBoundingClientRect();
  const size = rect.width / 8;
  const col = Math.floor((x - rect.left) / size);
  const row = Math.floor((y - rect.top) / size);

  if (col < 0 || col > 7 || row < 0 || row > 7) return null;

  return repOrientation === "w"
    ? FILES[col] + (8 - row)
    : FILES[7 - col] + (row + 1);
}

function findKingSquare(color) {
  const king = view
    .board()
    .flat()
    .find((p) => p && p.type === "k" && p.color === color);
  return king ? king.square : null;
}

let lastRepRenderSig = null;
let drillAnimateNext = false; // rakip hamlesi gibi sistem hamleleri için animasyon isteği

function renderRepertoireBoard(animate = true) {
  if (!repBoardEl) return;

  const displayGame = drill ? drillGame : syncRepView();
  const history = displayGame.history({ verbose: true });
  const lastMove = history[history.length - 1];

  // Aynı pozisyon zaten çizildiyse (ve animasyon istenmiyorsa) tahtayı yeniden kurma:
  // devam eden taş animasyonu silinmesin.
  const renderSig = [
    displayGame.fen(),
    lastMove ? lastMove.from + lastMove.to : "",
    repSelectedSquare,
    repLegalMoves.map((m) => m.to).join(","),
    drillHintSquares.join(","),
    (drill?.premoves || []).map((p) => p.from + p.to).join(","),
    repOrientation,
  ].join("|");
  if (
    !animate &&
    renderSig === lastRepRenderSig &&
    repBoardEl.children.length
  ) {
    return;
  }
  lastRepRenderSig = renderSig;

  const animMove =
    typeof animate === "object" && animate !== null
      ? animate
      : animate
        ? lastMove
        : null;

  let oldPieceRect = null;

  if (animMove && animMove.from) {
    const oldPiece = repBoardEl.querySelector(
      `[data-square="${animMove.from}"] .piece`,
    );
    if (oldPiece) {
      oldPieceRect = oldPiece.getBoundingClientRect();
    }
  }

  const __out = patchTarget(repBoardEl);

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const squareName =
        repOrientation === "w"
          ? FILES[col] + (8 - row)
          : FILES[7 - col] + (row + 1);

      const fileIndex = FILES.indexOf(squareName[0]);
      const rankNumber = Number(squareName[1]);

      const square = document.createElement("div");
      square.className =
        "square " + ((fileIndex + rankNumber) % 2 === 0 ? "light" : "dark");
      square.dataset.square = squareName;

      if (drillHintSquares.includes(squareName)) {
        square.classList.add("drill-hint");
      }
      if (drill && pmHas(drill.premoves, squareName)) {
        square.classList.add("premove");
      }

      if (repSelectedSquare === squareName) {
        square.classList.add("selected");
      }

      const playedLastMove = displayGame.history({ verbose: true }).at(-1);
      if (
        playedLastMove &&
        (playedLastMove.from === squareName || playedLastMove.to === squareName)
      ) {
        square.classList.add("last-move");
      }

      const legalMove = repLegalMoves.find((move) => move.to === squareName);
      if (legalMove) {
        square.classList.add("legal");
        if (legalMove.captured) square.classList.add("capture");
      }

      const piece = displayGame.get(squareName);
      if (piece) {
        square.appendChild(pieceNode(piece.color, piece.type));
      }

      if (col === 0) addCoord(square, "rank", squareName[1]);
      if (row === 7) addCoord(square, "file", squareName[0]);

      __out.appendChild(square);
    }
  }
  patchDone(repBoardEl, __out);

  if (animMove && oldPieceRect && animMove.to) {
    const toSquare = repBoardEl.querySelector(`[data-square="${animMove.to}"]`);
    const newPiece = toSquare?.querySelector(".piece");

    if (newPiece) {
      const newRect = newPiece.getBoundingClientRect();
      const deltaX = oldPieceRect.left - newRect.left;
      const deltaY = oldPieceRect.top - newRect.top;

      newPiece.style.transition = "none";
      newPiece.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
      newPiece.offsetHeight;

      requestAnimationFrame(() => {
        newPiece.style.transition = animTransition();
        newPiece.style.transform = "translate(0, 0)";
      });
    }
  }
}

function renderRepertoireMoves() {
  if (!repMovesEl) return;
  const scrollTop = repMovesEl.scrollTop;

  const currentGame = drill ? drillGame : repertoireGame;
  const history = currentGame.history();
  const activePly = drill ? history.length : (repViewPly ?? history.length);

  repMovesEl.innerHTML = "";

  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");

    const white = document.createElement("span");
    white.className = "move" + (i + 1 === activePly ? " active" : "");
    white.dataset.ply = i + 1;
    white.textContent = history[i];
    li.appendChild(white);

    if (history[i + 1]) {
      const black = document.createElement("span");
      black.className = "move" + (i + 2 === activePly ? " active" : "");
      black.dataset.ply = i + 2;
      black.textContent = history[i + 1];
      li.appendChild(black);
    }

    repMovesEl.appendChild(li);
  }

  repMovesEl.scrollTop = scrollTop;

  // Keep the active move visible by scrolling ONLY the moves list. (The old
  // scrollIntoView() also scrolled the whole page, which on mobile pushed the
  // screen down with every added move.)
  const activeEl = repMovesEl.querySelector(".move.active");
  if (activeEl) {
    const top = activeEl.offsetTop - repMovesEl.offsetTop;
    const bottom = top + activeEl.offsetHeight;
    const viewTop = repMovesEl.scrollTop;
    const viewBottom = viewTop + repMovesEl.clientHeight;
    if (top < viewTop) repMovesEl.scrollTop = Math.max(0, top - 6);
    else if (bottom > viewBottom)
      repMovesEl.scrollTop = bottom - repMovesEl.clientHeight + 6;
  }
}

function endAnalyseDrag(e, cancelled = false) {
  if (!analyseDrag) return;

  const { from, moved, wasSelected, ghost } = analyseDrag;
  if (ghost) ghost.remove();

  setAnalyseHover(analyseHoverSquare, false);
  analyseHoverSquare = null;
  analyseDrag = null;

  if (!moved) {
    if (wasSelected) clearAnalyseSelection();
    renderAnalyseBoard();
    return;
  }

  const target = cancelled
    ? null
    : analyseSquareFromPoint(e.clientX, e.clientY);

  if (target && analyseLegalMoves.some((move) => move.to === target)) {
    pickPromotion(analyseGame, from, target).then((p) => {
      if (p) makeAnalyseMove(from, target, p, false);
      else renderAnalyseBoard();
    });
    return;
  }

  if (target !== from) clearAnalyseSelection();
  renderAnalyseBoard();
}

// ---- Repertoire editörü: motorun en iyi hamleleri (ok olarak) ----
const REP_BEST_KEY = "azurite-rep-best";
const REP_BEST_CHOICES = [1, 3, 5, 7];
let repBestN = (() => {
  const saved = readJson(REP_BEST_KEY, {});
  if (saved.off) return 0;
  return REP_BEST_CHOICES.includes(saved.n) ? saved.n : 3;
})();
let repBestSvg = null;

function repBestSvgEl() {
  if (!repBoardEl) return null;
  if (!repBestSvg) {
    repBestSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    repBestSvg.setAttribute("class", "board-arrows rep-best-arrows");
    repBestSvg.setAttribute("viewBox", "0 0 8 8");
    repBestSvg.setAttribute("aria-hidden", "true");
    // Kullanıcının kendi okları (z-index 6) bunun üstünde kalsın
    repBestSvg.style.zIndex = "5";
  }
  if (repBestSvg.parentNode !== repBoardEl) repBoardEl.appendChild(repBestSvg);
  return repBestSvg;
}

function repBestCenter(square) {
  const file = "abcdefgh".indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  const white = repOrientation === "w";
  return {
    x: (white ? file : 7 - file) + 0.5,
    y: (white ? 7 - rank : rank) + 0.5,
  };
}

function repBestArrowEl(from, to, opacity) {
  const NS = "http://www.w3.org/2000/svg";
  const a = repBestCenter(from);
  const b = repBestCenter(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const head = 0.42;
  const halfBase = 0.26;
  const tipX = b.x - ux * 0.08;
  const tipY = b.y - uy * 0.08;
  const baseX = tipX - ux * head;
  const baseY = tipY - uy * head;
  const color = "var(--arrow-color, var(--accent-strong))";

  const g = document.createElementNS(NS, "g");
  g.setAttribute("opacity", opacity.toFixed(2));
  const line = document.createElementNS(NS, "line");
  line.setAttribute("x1", a.x + ux * 0.2);
  line.setAttribute("y1", a.y + uy * 0.2);
  line.setAttribute("x2", baseX + ux * 0.02);
  line.setAttribute("y2", baseY + uy * 0.02);
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", "0.17");
  const poly = document.createElementNS(NS, "polygon");
  poly.setAttribute(
    "points",
    `${tipX},${tipY} ${baseX - uy * halfBase},${baseY + ux * halfBase} ${baseX + uy * halfBase},${baseY - ux * halfBase}`,
  );
  poly.setAttribute("fill", color);
  g.append(line, poly);
  return g;
}

// En iyi hamle tam opak; sıra düştükçe giderek daha saydam
function repBestOpacity(index, count) {
  if (count <= 1) return 1;
  return 1 - (index / count) * 0.8;
}

function drawRepBestArrows() {
  const svg = repBestSvgEl();
  if (!svg) return;
  svg.replaceChildren();
  let active = false;
  try {
    active = !!editor && !drill && !!repBestN && repViewPly === null;
  } catch {
    active = false; // sayfa ilk kurulurken değişkenler henüz hazır değilse
  }
  if (!active) return;
  if (requestedEvaluationTarget !== "repertoire") return;

  const fen = repertoireGame.fen();
  const lines = [...analysisLinesByRank.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([, line]) => line)
    .filter((line) => line.fen === fen && line.pv?.[0])
    .slice(0, repBestN);

  // Düşük sıradakiler önce çizilsin, en iyi hamle en üstte kalsın
  for (let i = lines.length - 1; i >= 0; i--) {
    const uci = lines[i].pv[0];
    svg.appendChild(
      repBestArrowEl(
        uci.slice(0, 2),
        uci.slice(2, 4),
        repBestOpacity(i, lines.length),
      ),
    );
  }
}

function renderRepBestControl() {
  const wrap = document.getElementById("rep-best-toggle");
  if (!wrap) return;
  for (const btn of wrap.querySelectorAll("button[data-n]")) {
    btn.classList.toggle("active", Number(btn.dataset.n) === repBestN);
  }
}

document.getElementById("rep-best-toggle")?.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-n]");
  if (!btn) return;
  const n = Number(btn.dataset.n);
  // Seçili olana tekrar basmak okları kapatır
  repBestN = repBestN === n ? 0 : n;
  writeJson(REP_BEST_KEY, { n: repBestN || n, off: repBestN === 0 });
  renderRepBestControl();
  drawRepBestArrows();
});

// Tahta yeniden çizilince ok katmanını geri ekle
if (repBoardEl) {
  new MutationObserver(() => {
    if (repBestSvg && repBestSvg.parentNode !== repBoardEl) repBestSvgEl();
  }).observe(repBoardEl, { childList: true });
}

function updateRepertoireBoard(animate = true) {
  renderRepertoireBoard(animate);
  renderRepertoireMoves();

  const displayGame = drill ? drillGame : syncRepView();

  if (repStatusEl) {
    repStatusEl.textContent =
      displayGame.turn() === "w" ? "White to move" : "Black to move";
  }

  renderRepertoireStrips(displayGame);
  renderRepertoireOpening(displayGame);
  requestEngineEvaluation(displayGame.fen(), "repertoire");
  drawRepBestArrows();
}

function updateRepertoirePage(animate = true) {
  updateRepertoireBoard(animate);
  renderRepertoire();
  renderRepLibrary();
}

// Repertoire tahtasında hamle: rakip sırasındaysa ön hamle olarak sıraya alınır
function repTryMove(from, to, animate = true) {
  const pc = repPremoveCtx();
  if (pc) {
    pmQueue(pc.list, from, to, "q");
    repSelectedSquare = null;
    repLegalMoves = [];
    updateRepertoireBoard(false);
    return true;
  }
  const currentGame = drill ? drillGame : repertoireGame;
  let played = null;
  try {
    played = currentGame.move({ from, to, promotion: "q" });
  } catch {}
  if (!played) return false;
  if (editor && !drill) editorRecordMove(played);
  repSelectedSquare = null;
  repLegalMoves = [];
  playSound(played.captured ? "capture" : "move");
  updateRepertoirePage(animate);
  if (drill) onDrillMove(played);
  return true;
}

// Seçim/yasal hamleler için kullanılacak oyun (ön hamlede sırası çevrilmiş kopya)
function repActiveGame() {
  const pc = repPremoveCtx();
  if (pc) return pmSim(drillGame, pc.color, pc.list) || drillGame;
  return drill ? drillGame : repertoireGame;
}

repBoardEl?.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || repDrag) return;
  const pc = repPremoveCtx();
  if (drill && drill.phase !== "your-move" && !pc) return;

  const name = repSquareFromPoint(e.clientX, e.clientY);
  if (!name) return;
  e.preventDefault();

  const currentGame = repActiveGame();
  const piece = currentGame.get(name);

  if (repSelectedSquare) {
    const move = repLegalMoves.find((m) => m.to === name);
    if (move) {
      if (repTryMove(repSelectedSquare, name)) repSuppressClick = true;
      return;
    }
  }

  if (pc && !(piece && piece.color === currentGame.turn())) {
    pc.list.length = 0; // boş kareye tıklamak ön hamleleri iptal eder
    repSelectedSquare = null;
    repLegalMoves = [];
    updateRepertoireBoard(false);
    return;
  }

  if (piece && piece.color === currentGame.turn()) {
    const wasSelected = repSelectedSquare === name;

    repSelectedSquare = name;
    repLegalMoves = pc
      ? pmMoves(currentGame, name)
      : currentGame.moves({ square: name, verbose: true });

    renderRepertoireBoard();

    repDrag = {
      from: name,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      wasSelected,
      ghost: null,
      size: 0,
    };
  }
});

function endRepDrag(e, cancelled = false) {
  if (!repDrag) return;

  const currentDrag = repDrag;
  const target = repSquareFromPoint(e.clientX, e.clientY);

  if (currentDrag.ghost) currentDrag.ghost.remove();

  const origin = repBoardEl.querySelector(
    `[data-square="${currentDrag.from}"] .piece`,
  );
  if (origin) origin.classList.remove("dragging");

  setRepHover(repHoverSquare, false);
  repHoverSquare = null;
  repDrag = null;

  if (cancelled || !currentDrag.moved || !target) return;

  const move = repLegalMoves.find((m) => m.to === target);
  if (!move) {
    renderRepertoireBoard();
    return;
  }

  repTryMove(currentDrag.from, target, false);
}

window.addEventListener("pointerup", (e) => endRepDrag(e));
window.addEventListener("pointercancel", (e) => endRepDrag(e, true));

window.addEventListener("pointermove", (e) => {
  if (!repDrag) return;

  if (!repDrag.moved) {
    const distance = Math.hypot(
      e.clientX - repDrag.startX,
      e.clientY - repDrag.startY,
    );
    if (distance < DRAG_THRESHOLD) return;
    startRepDrag();
  }

  moveRepGhost(e.clientX, e.clientY);
  updateRepHover(repSquareFromPoint(e.clientX, e.clientY));
});

repBoardEl?.addEventListener("click", (event) => {
  if (repSuppressClick) {
    repSuppressClick = false;
    return;
  }
  if (repDrag) return;

  const square = event.target.closest(".square");
  if (!square) return;

  const name = square.dataset.square;
  const currentGame = repActiveGame();
  const piece = currentGame.get(name);

  if (repSelectedSquare) {
    const move = repLegalMoves.find((m) => m.to === name);
    if (move && repTryMove(repSelectedSquare, name)) return;
  }

  if (piece && piece.color === currentGame.turn()) {
    repSelectedSquare = name;
    const pc = repPremoveCtx();
    repLegalMoves = pc
      ? pmMoves(currentGame, name)
      : currentGame.moves({ square: name, verbose: true });
  } else {
    repSelectedSquare = null;
    repLegalMoves = [];
  }

  updateRepertoireBoard();
});

repBackBtn?.addEventListener("click", () => {
  repertoireGame.undo();
  repSelectedSquare = null;
  repLegalMoves = [];
  updateRepertoirePage(false);
});

repResetBtn?.addEventListener("click", () => {
  repertoireGame.reset();
  repViewPly = null;
  repSelectedSquare = null;
  repLegalMoves = [];
  updateRepertoirePage();
});

repMovesEl?.addEventListener("click", (e) => {
  const moveEl = e.target.closest(".move");
  if (!moveEl || drill) return;
  goToRepPlyAnimated(Number(moveEl.dataset.ply));
});

repFlipBtn?.addEventListener("click", () => {
  repOrientation = repOrientation === "w" ? "b" : "w";
  updateRepertoireBoard();
});

function syncRepView() {
  const moves = repertoireGame.history();
  const total = moves.length;

  if (repViewPly === null || repViewPly >= total) {
    repViewPly = null;
    return repertoireGame;
  }

  const view = new Chess();
  for (let i = 0; i < repViewPly; i++) {
    view.move(moves[i]);
  }
  return view;
}

function goToPly(ply) {
  const total = game.history().length;
  viewPly = Math.max(0, Math.min(ply, total));
  if (viewPly >= total) viewPly = null;

  selectedSquare = null;
  legalMoves = [];
  update(false);
}

let stockfishWorker = null;
let engineReady = false;
let engineBusy = false;
let engineStopping = false;

let pendingEngineFen = null;
let activeEngineFen = null;
let requestedEngineFen = null;
let analysisLinesByRank = new Map();

let requestedEvaluationTarget = "play";

function initStockfish() {
  try {
    stockfishWorker = new Worker(
      "./assets/stockfish/stockfish-19-lite-single.js",
    );

    stockfishWorker.onmessage = (event) => {
      const message = String(event.data).trim();

      if (message === "uciok") {
        stockfishWorker.postMessage("isready");
        return;
      }

      if (message === "readyok") {
        engineReady = true;
        if (pendingEngineFen) startEngineAnalysis(pendingEngineFen);
        return;
      }

      if (message.startsWith("info ")) {
        if (
          engineStopping ||
          !engineBusy ||
          activeEngineFen !== requestedEngineFen
        ) {
          return;
        }
        parseEngineInfo(message);
        return;
      }

      if (message.startsWith("bestmove")) {
        engineBusy = false;
        engineStopping = false;
        activeEngineFen = null;

        if (pendingEngineFen && engineReady) {
          startEngineAnalysis(pendingEngineFen);
        } else {
          // Sonuç gelmediyse (ör. mat/pat pozisyonu) soluk satırlar takılı kalmasın
          if (analysisLinesEl?.classList.contains("stale"))
            analysisLinesEl.innerHTML = "";
          if (analyseAnalysisLinesEl?.classList.contains("stale"))
            analyseAnalysisLinesEl.innerHTML = "";
          analysisLinesEl?.classList.remove("stale");
          analyseAnalysisLinesEl?.classList.remove("stale");
        }
      }
    };

    stockfishWorker.onerror = (error) => {
      console.error("Stockfish error:", error);
      if (evaluationScoreEl) evaluationScoreEl.textContent = "Engine error";
    };

    stockfishWorker.postMessage("uci");
  } catch (error) {
    console.error("Could not start Stockfish:", error);
    if (evaluationScoreEl) evaluationScoreEl.textContent = "Engine unavailable";
  }
}

function requestEngineEvaluation(fen, target = "play") {
  if (!stockfishWorker) return;

  const targetChanged = target !== requestedEvaluationTarget;
  const fenChanged = fen !== requestedEngineFen;

  if (!fenChanged && !targetChanged) return;

  requestedEvaluationTarget = target;
  requestedEngineFen = fen;
  analysisFen = fen;
  analysisLinesByRank.clear();

  // Eski satırları silme (yerleşim zıplamasın): soluk bırak, yeni sonuçlar gelince değişir
  if (target === "analyse" && analyseAnalysisLinesEl) {
    analyseAnalysisLinesEl.classList.add("stale");
    if (analyseAnalysisStatusEl)
      analyseAnalysisStatusEl.textContent = "Analyzing 7 lines...";
  } else if (analysisLinesEl) {
    analysisLinesEl.classList.add("stale");
    if (analysisStatusEl) analysisStatusEl.textContent = "Analyzing 7 lines...";
  }

  pendingEngineFen = fen;
  if (!engineReady) return;

  if (engineBusy) {
    engineStopping = true;
    stockfishWorker.postMessage("stop");
    return;
  }

  startEngineAnalysis(fen);
}

function startEngineAnalysis(fen) {
  if (!stockfishWorker || !engineReady) return;

  pendingEngineFen = null;
  activeEngineFen = fen;
  engineBusy = true;
  engineStopping = false;
  analysisLinesByRank.clear();

  // Performance mode: fewer lines and a lower depth keep phones and tablets responsive
  const lite = isLite();
  const liveDepth = settings.liveDepth || ENGINE_DEPTH_DEFAULT;
  stockfishWorker.postMessage(`setoption name MultiPV value ${lite ? 3 : 7}`);
  stockfishWorker.postMessage(`position fen ${fen}`);
  stockfishWorker.postMessage(
    `go depth ${lite ? Math.min(liveDepth, 11) : liveDepth}`,
  );
}

function parseEngineInfo(message) {
  const depthMatch = message.match(/\bdepth (\d+)/);
  const depth = depthMatch ? Number(depthMatch[1]) : 0;

  if (depth < 1) return;
  if (/\b(lowerbound|upperbound)\b/.test(message)) return;
  if (!activeEngineFen || activeEngineFen !== requestedEngineFen) return;

  const multipvMatch = message.match(/\bmultipv (\d+)/);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  if (multipv < 1 || multipv > 7) return;

  const pvMatch = message.match(/\bpv (.+)$/);
  const cpMatch = message.match(/\bscore cp (-?\d+)/);
  const mateMatch = message.match(/\bscore mate (-?\d+)/);

  if (!pvMatch || (!cpMatch && !mateMatch)) return;

  const sideToMove = activeEngineFen.split(" ")[1];
  let score;
  let scoreText;
  let whiteScore;

  if (mateMatch) {
    score = Number(mateMatch[1]);
    if (sideToMove === "b") score = -score;
    whiteScore = score > 0 ? 1000 : -1000;
    scoreText = score > 0 ? `+M${score}` : `-M${Math.abs(score)}`;
  } else {
    score = Number(cpMatch[1]);
    if (sideToMove === "b") score = -score;
    whiteScore = score;
    const pawns = score / 100;
    scoreText = `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
  }

  analysisLinesByRank.set(multipv, {
    fen: activeEngineFen,
    pv: pvMatch[1].trim().split(/\s+/).slice(0, 4),
    depth,
    score,
    scoreText,
  });

  const lines = [1, 2, 3, 4, 5, 6, 7]
    .map((rank) => analysisLinesByRank.get(rank))
    .filter(Boolean);

  if (requestedEvaluationTarget === "analyse") {
    renderAnalyseAnalysisLines(lines);
  } else {
    renderAnalysisLines(lines);
    if (requestedEvaluationTarget === "repertoire") drawRepBestArrows();
  }

  if (multipv === 1) {
    if (requestedEvaluationTarget === "repertoire") {
      renderRepertoireEvaluation(whiteScore, scoreText);
    } else if (requestedEvaluationTarget === "analyse") {
      renderAnalyseEvaluation(whiteScore, scoreText);
    } else {
      renderEvaluation(whiteScore, scoreText);
    }
  }
}

function renderEvaluation(whiteScore, scoreText) {
  let safePercent = 50;

  if (scoreText.includes("M")) {
    safePercent = scoreText.startsWith("+") ? 100 : 0;
  } else {
    const clamped = Math.max(-1000, Math.min(1000, whiteScore));
    const whitePercent = 100 / (1 + Math.exp(-clamped / 300));
    safePercent = Math.max(5, Math.min(95, whitePercent));
  }

  if (
    evaluationBarEl &&
    evaluationWhiteEl &&
    evaluationBlackEl &&
    evaluationScoreEl
  ) {
    evaluationWhiteEl.style.height = `${safePercent}%`;
    evaluationBlackEl.style.height = `${100 - safePercent}%`;
    evaluationBarEl.style.flexDirection =
      orientation === "w" ? "column-reverse" : "column";
    evaluationScoreEl.textContent = scoreText;
  }
}

function renderAnalyseEvaluation(whiteScore, scoreText) {
  const bar = document.getElementById("analyse-evaluation-bar");
  const white = document.getElementById("analyse-evaluation-white");
  const black = document.getElementById("analyse-evaluation-black");
  const score = document.getElementById("analyse-evaluation-score");

  if (!bar || !white || !black || !score) return;

  const clamped = Math.max(-1000, Math.min(1000, whiteScore));
  const whitePercent = 100 / (1 + Math.exp(-clamped / 300));
  const safePercent = Math.max(5, Math.min(95, whitePercent));

  white.style.height = `${safePercent}%`;
  black.style.height = `${100 - safePercent}%`;
  bar.style.flexDirection =
    analyseOrientation === "w" ? "column-reverse" : "column";
  score.textContent = scoreText;
}

function renderRepertoireEvaluation(whiteScore, scoreText) {
  const clamped = Math.max(-1000, Math.min(1000, whiteScore));
  const whitePercent = 100 / (1 + Math.exp(-clamped / 300));
  const safePercent = Math.max(5, Math.min(95, whitePercent));

  if (
    repEvaluationBarEl &&
    repEvaluationWhiteEl &&
    repEvaluationBlackEl &&
    repEvaluationScoreEl
  ) {
    repEvaluationWhiteEl.style.height = `${safePercent}%`;
    repEvaluationBlackEl.style.height = `${100 - safePercent}%`;
    repEvaluationBarEl.style.flexDirection =
      orientation === "w" ? "column-reverse" : "column";
    repEvaluationScoreEl.textContent = scoreText;
  }
}

function renderBoard(animate = true) {
  const history = view.history({ verbose: true });
  const lastMove = history[history.length - 1];

  const animMove =
    typeof animate === "object" && animate !== null
      ? animate
      : animate
        ? lastMove
        : null;

  let oldPieceRect = null;

  if (animMove && animMove.from) {
    const fromSquare = boardEl.querySelector(
      `[data-square="${animMove.from}"]`,
    );
    const oldPiece = fromSquare?.querySelector(".piece");
    if (oldPiece) oldPieceRect = oldPiece.getBoundingClientRect();
  }

  const __out = patchTarget(boardEl);

  const arrowLayer = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  arrowLayer.classList.add("learn-arrow-layer");
  arrowLayer.setAttribute("viewBox", "0 0 8 8");
  arrowLayer.setAttribute("preserveAspectRatio", "none");
  arrowLayer.setAttribute("aria-hidden", "true");

  const checkSquare = view.inCheck() ? findKingSquare(view.turn()) : null;

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const name = squareName(row, col);
      const fileIndex = FILES.indexOf(name[0]);
      const rankNumber = Number(name[1]);

      const squareEl = document.createElement("div");
      squareEl.className =
        "square " + ((fileIndex + rankNumber) % 2 === 0 ? "light" : "dark");
      squareEl.dataset.square = name;

      if (drillHintSquares.includes(name)) squareEl.classList.add("drill-hint");
      if (trainMode && trainHintSquares.includes(name))
        squareEl.classList.add("drill-hint");

      if (learnHintMove) {
        if (name === learnHintMove.from) squareEl.classList.add("learn-from");
        if (name === learnHintMove.to) squareEl.classList.add("learn-to");
      }

      if (lastMove && (name === lastMove.from || name === lastMove.to)) {
        squareEl.classList.add("last-move");
      }

      if (trainMode && trainCorrectSquares.includes(name)) {
        squareEl.classList.add("train-correct");
      }

      if (name === selectedSquare) squareEl.classList.add("selected");
      if (name === checkSquare) squareEl.classList.add("check");
      if (pmHas(playPremoveRaw(), name)) squareEl.classList.add("premove");

      const move = legalMoves.find((m) => m.to === name);
      if (move) {
        squareEl.classList.add("legal");
        if (move.captured) squareEl.classList.add("capture");
      }

      const piece = view.get(name);
      if (piece) squareEl.appendChild(pieceNode(piece.color, piece.type));

      if (col === 0) addCoord(squareEl, "rank", name[1]);
      if (row === 7) addCoord(squareEl, "file", name[0]);

      __out.appendChild(squareEl);
    }
  }
  patchDone(boardEl, __out);

  if (animMove && oldPieceRect && animMove.to) {
    const toSquare = boardEl.querySelector(`[data-square="${animMove.to}"]`);
    const newPiece = toSquare?.querySelector(".piece");

    if (newPiece) {
      const newRect = newPiece.getBoundingClientRect();
      const deltaX = oldPieceRect.left - newRect.left;
      const deltaY = oldPieceRect.top - newRect.top;

      newPiece.style.transition = "none";
      newPiece.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
      newPiece.offsetHeight;

      requestAnimationFrame(() => {
        newPiece.style.transition = animTransition();
        newPiece.style.transform = "translate(0, 0)";
      });
    }
  }
}

function analyseSquareFromPoint(x, y) {
  const rect = analyseBoardEl.getBoundingClientRect();
  const size = rect.width / 8;
  const col = Math.floor((x - rect.left) / size);
  const row = Math.floor((y - rect.top) / size);

  if (col < 0 || col > 7 || row < 0 || row > 7) return null;

  return analyseOrientation === "w"
    ? FILES[col] + (8 - row)
    : FILES[7 - col] + (row + 1);
}

function clearAnalyseSelection() {
  analyseSelectedSquare = null;
  analyseLegalMoves = [];
}

function startAnalyseDrag() {
  analyseDrag.moved = true;
  const size = analyseBoardEl.getBoundingClientRect().width / 8;
  const ghost = createPieceEl(
    analyseDrag.piece.color,
    analyseDrag.piece.type,
    "drag-ghost",
  );

  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  document.body.appendChild(ghost);

  analyseDrag.ghost = ghost;
  analyseDrag.size = size;

  const origin = analyseBoardEl.querySelector(
    `[data-square="${analyseDrag.from}"] .piece`,
  );
  if (origin) origin.classList.add("dragging");
}

function moveAnalyseGhost(x, y) {
  if (!analyseDrag?.ghost) return;
  analyseDrag.ghost.style.left = `${x - analyseDrag.size / 2}px`;
  analyseDrag.ghost.style.top = `${y - analyseDrag.size / 2}px`;
}

function setAnalyseHover(name, on) {
  if (!name) return;
  const square = analyseBoardEl.querySelector(`[data-square="${name}"]`);
  if (square) square.classList.toggle("drag-over", on);
}

function updateAnalyseHover(name) {
  if (name === analyseHoverSquare) return;
  setAnalyseHover(analyseHoverSquare, false);
  analyseHoverSquare = name;
  setAnalyseHover(name, true);
}

function makeAnalyseMove(from, to, promotion = "q", animate = true) {
  const target = analyseGame.get(to);
  const move = analyseGame.move({ from, to, promotion });

  if (!move) return false;

  if (analyseCurrentPly < analyseHistory.length) {
    if (analyseGameLoaded && !analyseMainLine) {
      analyseMainLine = {
        history: [...analyseHistory],
        classes: [...analyseMoveClasses],
        ply: analyseCurrentPly,
        shared: analyseCurrentPly,
      };
    } else if (analyseMainLine) {
      analyseMainLine.shared = Math.min(
        analyseMainLine.shared,
        analyseCurrentPly,
      );
    }
    analyseMoveClasses = analyseMoveClasses.slice(0, analyseCurrentPly + 1);
  }

  updateVariationBar();
  analyseHistory = analyseHistory.slice(0, analyseCurrentPly);
  analyseHistory.push(move.san);
  analyseCurrentPly++;

  if (analyseGame.isCheckmate()) playSound("gameover");
  else if (analyseGame.inCheck()) playSound("check");
  else if (move.flags.includes("k") || move.flags.includes("q"))
    playSound("castle");
  else if (move.flags.includes("p")) playSound("promote");
  else if (target || move.flags.includes("e")) playSound("capture");
  else playSound("move");

  clearAnalyseSelection();
  renderAnalyseBoard(animate);
  renderAnalyseMoves();

  const statusEl = document.getElementById("analyse-status");
  if (statusEl) {
    statusEl.textContent =
      `Move ${Math.ceil(analyseCurrentPly / 2)} · ` +
      `${analyseCurrentPly % 2 ? "White" : "Black"} played`;
  }

  requestEngineEvaluation(analyseGame.fen(), "analyse");
  return true;
}

const BADGE_IMAGES = {
  brilliant: "./assets/badges/brilliant.png",
  great: "./assets/badges/great.png",
  best: "./assets/badges/best.png",
  excellent: "./assets/badges/excellent.png",
  good: "./assets/badges/good.png",
  inaccuracy: "./assets/badges/inaccuracy.png",
  mistake: "./assets/badges/mistake.png",
  blunder: "./assets/badges/blunder.png",
};

const BADGE_FALLBACK = {
  brilliant: "!!",
  great: "!",
  best: "★",
  excellent: "✓",
  good: "✓",
  inaccuracy: "?!",
  mistake: "?",
  blunder: "??",
};

function renderAnalyseBoard(animate = false) {
  paintAnalyseStrips();
  paintAnalyseClocks();
  if (!analyseBoardEl) return;

  const lastMove =
    animate === true
      ? analyseGame.history({ verbose: true }).at(-1)
      : animate || null;
  let oldPieceRect = null;

  if (animate && lastMove) {
    const oldPiece = analyseBoardEl.querySelector(
      `[data-square="${lastMove.from}"] .piece`,
    );
    if (oldPiece) oldPieceRect = oldPiece.getBoundingClientRect();
  }

  const __out = patchTarget(analyseBoardEl);

  const playedMove = analyseGame.history({ verbose: true }).at(-1);
  const currentClass = analyseMoveClasses[analyseCurrentPly];
  const badgeSquare = currentClass && playedMove ? playedMove.to : null;

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const name =
        analyseOrientation === "w"
          ? FILES[col] + (8 - row)
          : FILES[7 - col] + (row + 1);

      const fileIndex = FILES.indexOf(name[0]);
      const rankNumber = Number(name[1]);

      const squareEl = document.createElement("div");
      squareEl.className =
        "square " + ((fileIndex + rankNumber) % 2 === 0 ? "light" : "dark");
      squareEl.dataset.square = name;

      if (name === analyseSelectedSquare) {
        squareEl.classList.add("analyse-selected");
      }

      const legalMove = analyseLegalMoves.find((move) => move.to === name);
      if (legalMove) {
        squareEl.classList.add(
          analyseGame.get(name)
            ? "analyse-legal-capture"
            : "analyse-legal-target",
        );
      }

      const piece = analyseGame.get(name);
      if (piece) squareEl.appendChild(pieceNode(piece.color, piece.type));

      if (name === badgeSquare) {
        const badge = document.createElement("span");
        badge.className = "move-badge";
        badge.dataset.cls = currentClass;

        const img = document.createElement("img");
        img.src = BADGE_IMAGES[currentClass] || "";
        img.alt = currentClass;
        // Rozet dosyası yoksa yazılı bir yedek göster
        img.onerror = () => {
          img.remove();
          badge.textContent = BADGE_FALLBACK[currentClass] || "•";
        };
        badge.appendChild(img);

        squareEl.appendChild(badge);
      }

      if (col === 0) addCoord(squareEl, "rank", name[1]);
      if (row === 7) addCoord(squareEl, "file", name[0]);

      __out.appendChild(squareEl);
    }
  }
  patchDone(analyseBoardEl, __out);

  if (animate && oldPieceRect && lastMove) {
    const newPiece = analyseBoardEl.querySelector(
      `[data-square="${lastMove.to}"] .piece`,
    );
    if (newPiece) {
      const newRect = newPiece.getBoundingClientRect();

      newPiece.style.transition = "none";
      newPiece.style.transform = `translate(${oldPieceRect.left - newRect.left}px, ${oldPieceRect.top - newRect.top}px)`;
      newPiece.offsetHeight;

      requestAnimationFrame(() => {
        newPiece.style.transition = animTransition();
        newPiece.style.transform = "translate(0, 0)";
      });
    }
  }
}

function addCoord(squareEl, type, text) {
  const el = document.createElement("span");
  el.className = `coord ${type}`;
  el.textContent = text;
  squareEl.appendChild(el);
}

// ---- Board patching (phones/tablets): reuse squares that did not change instead of rebuilding all 64 ----
const pieceTpl = new Map();
function pieceNode(color, type) {
  if (!isLite()) return createPieceEl(color, type);
  const k = color + type;
  let t = pieceTpl.get(k);
  if (!t) {
    t = createPieceEl(color, type);
    pieceTpl.set(k, t);
  }
  const el =
    t.complete && t.naturalWidth
      ? t.cloneNode(false)
      : createPieceEl(color, type);
  el.dataset.pk = k;
  return el;
}

function patchTarget(host) {
  if (isLite() && host.querySelectorAll(":scope > .square").length === 64)
    return document.createDocumentFragment();
  host.innerHTML = "";
  return host;
}

function squareSig(sq) {
  let out = sq.className + "|" + sq.dataset.square;
  for (const c of sq.children)
    out +=
      "|" +
      c.className +
      "," +
      (c.dataset.pk || "") +
      "," +
      (c.dataset.cls || "") +
      "," +
      c.textContent;
  return out;
}

function patchDone(host, out) {
  if (out === host) return;
  try {
    for (const c of [...host.children])
      if (!c.classList.contains("square")) c.remove();
    const cur = [...host.children];
    const fresh = [...out.children];
    if (cur.length !== 64 || fresh.length !== 64) {
      host.textContent = "";
      host.appendChild(out);
      return;
    }
    for (let i = 0; i < 64; i++) {
      if (squareSig(cur[i]) !== squareSig(fresh[i]))
        host.replaceChild(fresh[i], cur[i]);
    }
  } catch (e) {
    host.textContent = "";
    host.append(...out.children);
  }
}

function renderStatus() {
  if (viewPly !== null) {
    const total = game.history().length;
    statusEl.textContent =
      viewPly === 0
        ? "Viewing start position"
        : `Viewing move ${viewPly} of ${total}`;
    return;
  }

  const side = game.turn() === "w" ? "White" : "Black";
  const winner = game.turn() === "w" ? "Black" : "White";

  if (game.isCheckmate()) {
    statusEl.textContent = `Checkmate - ${winner} wins`;
  } else if (game.isStalemate()) {
    statusEl.textContent = "Draw by stalemate";
  } else if (game.isDraw()) {
    statusEl.textContent = "Draw";
  } else {
    statusEl.textContent =
      `${side} to move` + (game.inCheck() ? " (check)" : "");
  }
}

function createMoveEl(san, ply, activePly) {
  const el = document.createElement("span");
  el.className = "move" + (ply === activePly ? " active" : "");
  el.dataset.ply = ply;
  el.textContent = san;
  return el;
}

function renderMoves() {
  const sanMoves = game.history();
  const activePly = viewPly ?? sanMoves.length;

  movesEl.innerHTML = "";
  for (let i = 0; i < sanMoves.length; i += 2) {
    const li = document.createElement("li");
    li.appendChild(createMoveEl(sanMoves[i], i + 1, activePly));
    if (sanMoves[i + 1]) {
      li.appendChild(createMoveEl(sanMoves[i + 1], i + 2, activePly));
    }
    movesEl.appendChild(li);
  }

  const activeEl = movesEl.querySelector(".move.active");
  if (activeEl) {
    movesEl.scrollTop = activeEl.offsetTop - movesEl.offsetTop - 10;
    // Telefonda Learn/Train: hamle şeridi yatay, aktif hamleye kaydır
    if (movesEl.scrollWidth > movesEl.clientWidth) {
      movesEl.scrollLeft = Math.max(
        0,
        activeEl.offsetLeft - movesEl.offsetLeft - movesEl.clientWidth + 90,
      );
    }
  }
}

const analyseMovesEl = document.getElementById("analyse-moves");

function renderAnalyseOpening() {
  const el = document.getElementById("analyse-opening");
  if (!el) return;
  el.classList.remove("dim");
  if (!openingBook) {
    el.textContent = "";
    return;
  }
  const sanMoves = analyseGame.history();
  if (sanMoves.length === 0) {
    el.textContent = analyseHistory.length ? "Starting position" : "";
    el.classList.add("dim");
    return;
  }
  const hit = openingBook.find(sanMoves, Chess);
  if (!hit) {
    el.textContent = "No named opening";
    el.classList.add("dim");
    return;
  }
  el.innerHTML = `<span class="eco">${hit.eco}</span> <span class="name">${hit.name}</span>`;
}

function renderAnalyseMoves() {
  renderAnalyseOpening();
  if (!analyseMovesEl) return;
  analyseMovesEl.innerHTML = "";

  for (let i = 0; i < analyseHistory.length; i += 2) {
    const li = document.createElement("li");

    for (const ply of [i + 1, i + 2]) {
      const san = analyseHistory[ply - 1];
      if (!san) break;

      const el = createMoveEl(san, ply, analyseCurrentPly);
      if (analyseMoveClasses[ply]) {
        el.dataset.cls = analyseMoveClasses[ply];
      }

      el.addEventListener("click", () => goToAnalysePly(ply));
      li.appendChild(el);
    }

    analyseMovesEl.appendChild(li);
  }

  const activeEl = analyseMovesEl.querySelector(".move.active");
  if (activeEl) {
    analyseMovesEl.scrollTop =
      activeEl.offsetTop - analyseMovesEl.offsetTop - 10;
  }
}

function playSoundForMove(move) {
  if (move.san.includes("#")) playSound("gameover");
  else if (move.san.includes("+")) playSound("check");
  else if (move.flags.includes("k") || move.flags.includes("q"))
    playSound("castle");
  else if (move.flags.includes("p")) playSound("promote");
  else if (move.captured) playSound("capture");
  else playSound("move");
}

function goToAnalysePly(ply, animate = true) {
  if (ply < 0 || ply > analyseHistory.length) return;

  const previousPly = analyseCurrentPly;
  analyseGame.reset();

  let lastPlayed = null;
  for (let i = 0; i < ply; i++) {
    lastPlayed = analyseGame.move(analyseHistory[i]);
  }

  let animation = false;
  const landedOnBrilliant =
    ply > previousPly &&
    analyseMoveClasses?.[ply] === "brilliant" &&
    !analyseMainLine;
  if (animate && ply === previousPly + 1 && lastPlayed) {
    animation = { from: lastPlayed.from, to: lastPlayed.to };
    if (landedOnBrilliant) playSound("brilliant");
    else playSoundForMove(lastPlayed);
  } else if (animate && ply === previousPly - 1) {
    const undone = analyseGame.move(analyseHistory[ply]);
    analyseGame.undo();
    animation = { from: undone.to, to: undone.from };
    fxMuted = true;
    playSoundForMove(undone);
    fxMuted = false;
  }

  // Hamle listesinden/grafikten atlayınca da brilliant hamleye gelince özel ses
  if (landedOnBrilliant && ply !== previousPly + 1) playSound("brilliant");

  analyseCurrentPly = ply;
  clearAnalyseSelection();

  renderAnalyseBoard(animation);
  renderAnalyseMoves();
  updateEvalGraphMarker();

  const statusEl = document.getElementById("analyse-status");
  if (statusEl) {
    statusEl.textContent =
      ply === 0
        ? "Starting position"
        : `Move ${Math.ceil(ply / 2)} · ${ply % 2 ? "White" : "Black"} played`;
  }

  requestEngineEvaluation(analyseGame.fen(), "analyse");
}

document.getElementById("analyse-btn-undo")?.addEventListener("click", () => {
  if (analyseCurrentPly <= 0) return;
  analyseSelectedSquare = null;
  analyseLegalMoves = [];
  goToAnalysePly(analyseCurrentPly - 1);
});

document.getElementById("analyse-btn-flip")?.addEventListener("click", () => {
  analyseOrientation = analyseOrientation === "w" ? "b" : "w";
  renderAnalyseBoard();
});

document.getElementById("analyse-btn-reset")?.addEventListener("click", () => {
  cancelReview();
  analyseEvalSeries = null;
  renderEvalGraph();
  analyseMainLine = null;
  analyseGameLoaded = false;
  updateVariationBar();
  analyseHistory = [];
  analyseMoveClasses = [];
  analyseCurrentPly = 0;
  analyseGame.reset();
  clearAnalyseSelection();

  document.getElementById("analyse-game-report").hidden = true;
  analyseGamesStatusEl.textContent = "";
  goToAnalysePly(0, false);
});

// "Great" rozeti için assets/badges/great.png gerekir. Dosyayı ekleyince true yap.
const ENABLE_GREAT_MOVES = false;
if (!ENABLE_GREAT_MOVES) {
  for (const side of ["white", "black"]) {
    const row = document
      .getElementById(`analyse-${side}-great`)
      ?.closest(".analyse-stat-row");
    if (row) row.hidden = true;
  }
}

let analyseMoveClasses = [];
let reviewRunId = 0;
// Mover ratings of the game being reviewed (PGN WhiteElo/BlackElo), used to
// give lower-rated players more leeway for brilliant moves (like chess.com).
let reviewRatings = { w: null, b: null };
let reviewEnginePromise = null;
let reviewWorker = null;
let analyseMainLine = null;
let analyseGameLoaded = false;

function updateVariationBar() {
  const bar = document.getElementById("analyse-variation-bar");
  if (bar) bar.hidden = !analyseMainLine;
}

document.getElementById("analyse-return-btn")?.addEventListener("click", () => {
  if (!analyseMainLine) return;

  const { history, classes, ply } = analyseMainLine;
  analyseHistory = history;
  analyseMoveClasses = classes;
  analyseMainLine = null;

  updateVariationBar();
  goToAnalysePly(ply, false);
});

// Analiz motoru havuzu: birden fazla Stockfish işçisi pozisyonları paralel değerlendirir
const enginePool = new EnginePool();

function runEvaluation(fen, depth = reviewDepth(), isCancelled = () => false) {
  return enginePool.evaluate(fen, depth, isCancelled);
}

// ---------------------------------------------------------------------------
// Deep brilliant verification (chess.com style).
//
// A real sacrifice is often not ranked first at review depth, and the position
// right after it looks bad because the compensation is beyond the horizon. So
// brilliant is NEVER awarded from the shallow review: every candidate (a piece
// sacrifice along the engine line, or a piece left en prise) is re-evaluated
// BEFORE and AFTER at the same, deeper depth, and src/review.js assessBrilliant()
// then checks that the sacrifice is real and lasting (not a trade, not regained
// a move later, not a piece that was lost anyway), that the move is best or
// nearly best, that the position afterwards is fine and that the best
// alternative was not already completely winning.
// The thresholds live in BRILLIANT_CFG (src/review.js).
// ---------------------------------------------------------------------------
const MOBILE = matchMedia("(pointer: coarse)").matches; // phones and tablets
const BRILLIANT_EXTRA_DEPTH = MOBILE ? 2 : 5; // verification depth = review depth + this
const BRILLIANT_MAX_DEPTH = MOBILE ? 15 : 19;
const BRILLIANT_BATCH = MOBILE ? 2 : 4; // candidates verified in parallel (engine pool)
const BRILLIANT_MAX_CHECKS_MOBILE = 6;

// Decides whether a candidate move deserves "brilliant". Never throws.
async function checkBrilliant({
  mv,
  i,
  moves,
  deepCache,
  depthUsed,
  isCancelled,
}) {
  try {
    const isRecapture =
      i > 0 && moves[i - 1].captured && moves[i - 1].to === mv.to;
    if (isRecapture) return { brilliant: false };

    const sign = mv.color === "w" ? 1 : -1;
    // Same depth for BEFORE and AFTER (comparing deep vs shallow inflates the loss).
    const depth = Math.min(
      depthUsed + BRILLIANT_EXTRA_DEPTH,
      BRILLIANT_MAX_DEPTH,
    );
    const kB = `bril:b:${depth}:${i}`;
    const kA = `bril:a:${depth}:${i}`;
    let dBefore = deepCache[kB];
    let dAfter = deepCache[kA];
    if (!dBefore || !dAfter) {
      const afterPos = new Chess(mv.fenAfter);
      const jobs = [
        dBefore
          ? Promise.resolve(dBefore)
          : runEvaluation(mv.fenBefore, depth, isCancelled),
        dAfter
          ? Promise.resolve(dAfter)
          : afterPos.isCheckmate()
            ? Promise.resolve({ cp: sign * 3000, best: null })
            : runEvaluation(mv.fenAfter, depth, isCancelled),
      ];
      [dBefore, dAfter] = await Promise.all(jobs);
      if (dBefore) deepCache[kB] = dBefore;
      if (dAfter) deepCache[kA] = dAfter;
    }
    if (isCancelled() || !dBefore || !dAfter) return { brilliant: false };

    const out = assessBrilliant({
      fenBefore: mv.fenBefore,
      mv,
      before: dBefore,
      after: dAfter,
      isRecapture,
      rating: reviewRatings[mv.color],
    });
    const info = { ply: i + 1, depth, ...out.info };
    console.log("[review] brilliant check", info);
    return { brilliant: out.brilliant, info };
  } catch (e) {
    console.log("[review] brilliant check error", e);
    return { brilliant: false };
  }
}

function cancelReview() {
  reviewRunId++;
  enginePool.cancelAll();
}

async function reviewGame(
  sanMoves,
  runId,
  whitePlayer = "",
  blackPlayer = "",
  targetUsername = "",
  quiet = false,
) {
  const reportPanel = quiet
    ? null
    : document.getElementById("analyse-game-report");
  const progressBox = quiet
    ? null
    : document.getElementById("analyse-progress-box");
  const reportContent = quiet
    ? null
    : document.getElementById("analyse-report-content");
  const progressText = quiet
    ? null
    : document.getElementById("analyse-progress-text");

  if (!quiet) {
    document.querySelectorAll(".report-you-badge").forEach((el) => el.remove());

    setText("analyse-white-accuracy", "--%");
    setText("analyse-black-accuracy", "--%");
    [
      "brilliant",
      "best",
      "great",
      "excellent",
      "good",
      "inaccuracies",
      "mistakes",
      "blunders",
    ].forEach((key) => {
      setText(`analyse-white-${key}`, "0");
      setText(`analyse-black-${key}`, "0");
    });

    const gamesContainer =
      document.getElementById("analyse-games-list") ||
      document.querySelector(".analyse-games-container");
    if (gamesContainer) gamesContainer.style.display = "none";

    if (reportPanel) reportPanel.hidden = false;
    if (progressBox) progressBox.style.display = "flex";
    if (reportContent) reportContent.style.display = "none";
    if (progressText) progressText.textContent = "Analyzing game... (0%)";

    // Analiz yüklenirken ekran spinner'a kayar (PC, tablet, telefon)
    if (progressBox) {
      requestAnimationFrame(() =>
        progressBox.scrollIntoView({ behavior: "smooth", block: "center" }),
      );
    }
  }

  const chess = new Chess();
  const moves = [];

  for (const san of sanMoves) {
    const fenBefore = chess.fen();
    const m = chess.move(san);

    moves.push({
      san: m.san,
      color: m.color,
      piece: m.piece,
      captured: m.captured,
      to: m.to,
      uci: m.from + m.to + (m.promotion ?? ""),
      fenBefore,
      fenAfter: chess.fen(),
    });
  }

  const total = moves.length;
  const depthUsed = reviewDepth();
  const cacheKey = reviewCacheKey(sanMoves, depthUsed);
  const cached = loadCachedReview(cacheKey, total + 1);
  const isCancelled = () => runId !== reviewRunId;
  const deepCache = cached?.deep || {};
  let evals;

  if (cached) {
    evals = cached.evals;
    if (progressText) progressText.textContent = "Loading saved analysis...";
  } else {
    evals = new Array(total + 1);
    let done = 0;
    const jobs = [];

    for (let i = 0; i <= total; i++) {
      const fen = i === 0 ? moves[0].fenBefore : moves[i - 1].fenAfter;
      const pos = new Chess(fen);
      let job;
      if (pos.isCheckmate()) {
        job = Promise.resolve({
          cp: pos.turn() === "w" ? -3000 : 3000,
          best: null,
        });
      } else if (pos.isDraw()) {
        job = Promise.resolve({ cp: 0, best: null });
      } else {
        job = runEvaluation(fen, depthUsed, isCancelled);
      }
      jobs.push(
        job.then((r) => {
          evals[i] = r;
          done++;
          if (progressText && !isCancelled()) {
            progressText.textContent = `Analyzing game... (${Math.round((done / (total + 1)) * 100)}%)`;
          }
        }),
      );
    }

    await Promise.all(jobs);
    if (isCancelled() || evals.some((e) => !e)) return;
  }

  if (runId !== reviewRunId) return;

  const summary = {};
  for (const color of ["w", "b"]) {
    summary[color] = {
      brilliant: 0,
      great: 0,
      excellent: 0,
      best: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      accs: [],
      weights: [],
    };
  }

  const classes = [];
  const weights = volatilityWeights(evals.map((e) => winPercent(e.cp)));

  let bookPlies = 0;
  if (openingBook && typeof openingBook.lookup === "function") {
    while (bookPlies < total && openingBook.lookup(moves[bookPlies].fenAfter)) {
      bookPlies++;
    }
  }

  // Tek bir hamleyi değerlendirir. before = hamle öncesi motor sonucu, after = sonrası.
  const judge = (mv, i, before, after) => {
    const sign = mv.color === "w" ? 1 : -1;
    const winBefore = winPercent(sign * before.cp);

    // Oynanan hamle motorun 1. ya da 2. çizgisiyle aynıysa, aynı aramadaki değeri kullan.
    let afterCp = after.cp;
    let pv = [mv.uci, ...(after.pv || [])];
    const line1 = before.lines?.[1];
    const line2 = before.lines?.[2];

    if (line1 && line1.pv[0] === mv.uci) {
      afterCp = line1.cp;
      pv = line1.pv;
    } else if (line2 && line2.pv[0] === mv.uci) {
      afterCp = line2.cp;
      pv = line2.pv;
    }

    const winAfter = winPercent(sign * afterCp);
    const loss = Math.max(0, winBefore - winAfter);
    const gap =
      before.second == null ? 0 : winBefore - winPercent(sign * before.second);

    // En iyi alternatif: oynanan hamle 1. çizgiyse 2. çizgi, değilse motorun 1. çizgisi
    let altCp = null;
    if (line1 && line1.pv[0] === mv.uci) altCp = line2 ? line2.cp : null;
    else if (line1) altCp = line1.cp;
    const winAlt = altCp === null ? null : winPercent(sign * altCp);
    const isRecapture =
      i > 0 && moves[i - 1].captured && moves[i - 1].to === mv.to;

    // How forced is the opponent's reply? (best vs second best answer in the position after the move)
    let oppGap = 0;
    if (after.second != null) {
      oppGap = winPercent(-sign * after.cp) - winPercent(-sign * after.second);
    }

    // Sacrifice size: material change along the engine line and the static exchange
    let sacrifice = 0;
    let persist = 0;
    let hang = 0;
    // Sacrifice measurement is static chess.js work (no engine), so do it for
    // every move: a real brilliant move can look like a loss at shallow depth.
    const needSwing = true;
    if (needSwing) {
      const swing = pvMaterialSwing(mv.fenBefore, pv, mv.color);
      const st = staticSacrifice(mv.fenBefore, mv.uci, mv.color);
      sacrifice = st.net; // gerçek feda (zaten asılı taşlar sayılmaz)
      hang = Math.max(-swing, st.raw); // blunder için: taş kaybı
      if (sacrifice >= 2)
        persist = persistentDeficit(mv.fenBefore, pv, mv.color);
    }

    // Brilliant is only awarded by the deep verification below (shallow evals
    // cannot tell a sacrifice from a trade), so the class here never is "brilliant".
    const cls = classifyMove({
      uci: mv.uci,
      best: before.best,
      loss,
      winBefore,
      winAfter,
      winAlt,
      gap,
      isRecapture,
      sacrificeSwing: -sacrifice,
      hangSwing: -hang,
      persist,
      oppGap,
      moverPiece: mv.piece,
      cpBefore: sign * before.cp,
      cpAfter: sign * afterCp,
      allowBrilliant: false,
    });

    // Brilliant candidate priority (0 = none): a piece sacrifice along the engine
    // line, a static piece sacrifice, or a piece left en prise. The shallow class
    // does not matter: a real sacrifice often looks like a mistake at review depth.
    let candidate = 0;
    if (
      !isRecapture &&
      mv.piece !== "k" &&
      !mv.san.includes("#") &&
      winAfter >= BRILLIANT_CFG.candidateMinWinAfter
    ) {
      const prof = sacrificeProfile(mv.fenBefore, pv, mv.color);
      candidate = Math.max(
        prof.firstLost >= BRILLIANT_CFG.minPieceValue ? prof.first : 0,
        sacrifice,
      );
      if (!candidate && leavesPieceEnPrise(mv.fenBefore, mv.uci)) candidate = 1;
    }
    return {
      cls,
      loss,
      winBefore,
      winAfter,
      winAlt,
      sacrifice,
      persist,
      candidate,
    };
  };

  // Pass 1: shallow judgement of every move
  const results = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    results[i] = judge(moves[i], i, evals[i], evals[i + 1]);
  }

  // Pass 2: brilliant candidates (most promising first). Book moves never get a badge.
  const candidates = [];
  for (let i = bookPlies; i < moves.length; i++) {
    if (results[i].candidate > 0) candidates.push(i);
  }
  candidates.sort(
    (a, b) => results[b].candidate - results[a].candidate || a - b,
  );
  const toCheck = candidates.slice(
    0,
    MOBILE ? BRILLIANT_MAX_CHECKS_MOBILE : BRILLIANT_CFG.maxChecks,
  );
  const brilliantReport = [];

  // Pass 3: classes, summary and the report on screen. Runs twice: right away
  // (no brilliant yet), then again when the deep checks are done.
  const finish = (final) => {
    for (const color of ["w", "b"]) {
      Object.assign(summary[color], {
        brilliant: 0,
        great: 0,
        excellent: 0,
        best: 0,
        good: 0,
        inaccuracy: 0,
        mistake: 0,
        blunder: 0,
        accs: [],
        weights: [],
      });
    }
    classes.length = 0;
    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      const s = summary[mv.color];
      const res = results[i];
      // book moves get no badge but still count in the report
      if (i >= bookPlies) classes[i + 1] = res.cls;
      s[res.cls]++;
      s.accs.push(moveAccuracy(res.loss));
      s.weights.push(weights[i]);
    }
    for (const color of ["w", "b"]) {
      const s = summary[color];
      s.accuracy = combineAccuracy(s.accs, s.weights);
    }

    if (quiet) return { summary, total };

    if (typeof analyseMainLine !== "undefined" && analyseMainLine) {
      analyseMainLine.classes = classes;
      analyseMoveClasses = classes.slice(0, analyseMainLine.shared + 1);
    } else {
      analyseMoveClasses = classes;
    }

    try {
      const sig = sanMoves.join(" ");
      let h = 5381;
      for (let i = 0; i < sig.length; i++)
        h = ((h << 5) + h + sig.charCodeAt(i)) | 0;
      const store = JSON.parse(localStorage.getItem("cx-game-acc") || "{}");
      store[h] = { w: summary.w.accuracy, b: summary.b.accuracy };
      localStorage.setItem("cx-game-acc", JSON.stringify(store));
    } catch {}

    if (final) {
      // keep the analysis: the same game at the same depth opens without the engine
      saveCachedReview(cacheKey, evals, deepCache);
      const mine = summary[analyseOrientation] || {};
      track("review", {
        id: cacheKey,
        brilliant: mine.brilliant || 0,
        accuracy: mine.accuracy || 0,
        mistakes: mine.mistake || 0,
        blunders: mine.blunder || 0,
      });
      if (targetUsername)
        saveGameAnalysis(
          sanMoves.join(" "),
          moves.map((mv, i) => ({
            color: mv.color,
            cls: results[i].cls,
            acc: moveAccuracy(results[i].loss),
            fen: mv.fenBefore,
          })),
          analyseOrientation,
          summary[analyseOrientation]?.accuracy,
        );
    }

    renderAnalyseReport({
      totalMoves: total,
      summary,
      whitePlayer,
      blackPlayer,
      targetUsername,
    });
    renderAnalyseMoves();
    renderAnalyseBoard();

    analyseEvalSeries = evals.map((e) => winPercent(e.cp));
    analyseGraphClasses = classes;
    renderEvalGraph();

    if (progressBox) progressBox.style.display = "none";
    if (reportContent) reportContent.style.display = "block";

    let note = document.getElementById("analyse-bril-note");
    if (!note) {
      note = document.createElement("p");
      note.id = "analyse-bril-note";
      note.className = "analyse-bril-note";
      reportContent?.prepend(note);
    }
    note.textContent = final ? "" : "Checking key moves for brilliant moves…";
    note.hidden = final;
  };

  // report first: the player can read it while the deep checks run
  const early = finish(toCheck.length === 0);
  if (!toCheck.length) return quiet ? early : undefined;

  for (let n = 0; n < toCheck.length; n += BRILLIANT_BATCH) {
    if (runId !== reviewRunId) return;
    const batch = toCheck.slice(n, n + BRILLIANT_BATCH);
    const probes = await Promise.all(
      batch.map((i) =>
        checkBrilliant({
          mv: moves[i],
          i,
          moves,
          deepCache,
          depthUsed,
          isCancelled: () => runId !== reviewRunId,
        }),
      ),
    );
    if (runId !== reviewRunId) return;
    batch.forEach((i, k) => {
      if (probes[k].brilliant) results[i] = { ...results[i], cls: "brilliant" };
      if (probes[k].info) brilliantReport.push(probes[k].info);
    });
  }
  if (brilliantReport.length) {
    console.log(
      "[review] brilliant candidates (reason = why accepted/rejected)",
    );
    console.table(
      brilliantReport.map((x) => ({
        ply: x.ply,
        move: x.san,
        brilliant: x.brilliant,
        reason: x.reason,
        loss: x.loss,
        winAfter: x.winPlayed,
        winAlt: x.winAlt,
        sacrifice: x.sacrifice,
        sustained: x.sustained,
        final: x.final,
        mate: x.mate,
        offered: x.offered,
        viaOffer: x.viaOffer,
        rating: x.rating,
      })),
    );
  }
  if (runId !== reviewRunId) return;
  const last = finish(true);
  return quiet ? last : undefined;
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function renderAnalyseReport({
  totalMoves,
  summary,
  whitePlayer,
  blackPlayer,
  targetUsername,
}) {
  const panel = document.getElementById("analyse-game-report");
  if (!panel) return;

  panel.hidden = false;
  setText("analyse-total-moves", totalMoves);

  const idKey = {
    brilliant: "brilliant",
    best: "best",
    great: "great",
    excellent: "excellent",
    good: "good",
    inaccuracy: "inaccuracies",
    mistake: "mistakes",
    blunder: "blunders",
  };

  for (const [color, name] of [
    ["w", "white"],
    ["b", "black"],
  ]) {
    const s = summary[color];
    setText(
      `analyse-${name}-accuracy`,
      s.accuracy === null ? "--%" : `${s.accuracy.toFixed(1)}%`,
    );

    for (const [cls, key] of Object.entries(idKey)) {
      setText(`analyse-${name}-${key}`, s[cls]);
    }
  }

  const statusEl = document.getElementById("analyse-games-status");
  if (statusEl) statusEl.textContent = "";

  updateYouBadge(whitePlayer, blackPlayer, targetUsername);
}

function updateYouBadge(whitePlayer, blackPlayer, targetUsername) {
  document.querySelectorAll(".report-you-badge").forEach((el) => el.remove());

  const currentUsername = (
    targetUsername ||
    document.getElementById("chesscom-username")?.value ||
    ""
  )
    .trim()
    .toLowerCase();

  const reportEl = document.getElementById("analyse-game-report");
  if (!reportEl || !currentUsername) return;

  let userColor = null;
  if (whitePlayer && blackPlayer) {
    if (whitePlayer.toLowerCase() === currentUsername) userColor = "white";
    else if (blackPlayer.toLowerCase() === currentUsername) userColor = "black";
  }

  if (userColor) {
    const headers = reportEl.querySelectorAll("h3, .column-title, th, strong");
    headers.forEach((header) => {
      const text = header.textContent.toLowerCase();
      const colorTr = userColor === "white" ? "beyaz" : "siyah";
      if (
        (text.includes(userColor) || text.includes(colorTr)) &&
        !header.querySelector(".report-you-badge")
      ) {
        const badge = document.createElement("span");
        badge.className = "report-you-badge";
        badge.textContent = "YOU";
        header.appendChild(badge);
      }
    });
  }
}

// player names (and ratings) above and below the analysis board, like the online board
let analyseStripKey = "";

function paintAnalyseStrips() {
  const top = document.getElementById("analyse-strip-top");
  const bottom = document.getElementById("analyse-strip-bottom");
  if (!top || !bottom) return;
  const names = {
    w: analysePgnMeta.white || "",
    b: analysePgnMeta.black || "",
  };
  const key = `${analyseOrientation}|${names.w}|${names.b}|${reviewRatings.w}|${reviewRatings.b}`;
  if (key === analyseStripKey) return;
  analyseStripKey = key;
  const colors = [
    "#3d8bfd",
    "#2fb85a",
    "#e8833a",
    "#b86bd6",
    "#d9a441",
    "#e0597a",
    "#4bb3c4",
    "#7c8cf0",
  ];
  const fill = (el, c) => {
    el.replaceChildren();
    const name =
      names[c] && names[c] !== "?" ? names[c] : c === "w" ? "White" : "Black";
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const who = document.createElement("span");
    who.className = "ol-who";
    const av = document.createElement("span");
    av.className = "ol-av";
    av.style.setProperty("--av", colors[h % colors.length]);
    const ini = document.createElement("b");
    ini.textContent = [...name.trim()][0]?.toUpperCase() || "?";
    av.appendChild(ini);
    const txt = document.createElement("span");
    txt.className = "strip-name ol-name";
    const b = document.createElement("b");
    b.textContent = name;
    const sm = document.createElement("small");
    sm.textContent =
      (c === "w" ? "White" : "Black") +
      (reviewRatings[c] ? ` · ${reviewRatings[c]}` : "");
    txt.append(b, sm);
    who.append(av, txt);
    const ck = document.createElement("span");
    ck.className = "ol-clock";
    ck.dataset.olClock = c;
    ck.hidden = true;
    el.append(who, ck);
  };
  const bottomColor = analyseOrientation === "b" ? "b" : "w";
  fill(bottom, bottomColor);
  fill(top, bottomColor === "w" ? "b" : "w");
}

function fmtAnalyseClock(s) {
  if (s < 10) return `0:${s.toFixed(1).padStart(4, "0")}`;
  const t = Math.ceil(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}
function paintAnalyseClocks() {
  const { base, list } = analyseClocks;
  const has = list.some((v) => v != null);
  const ply = analyseMainLine
    ? Math.min(analyseCurrentPly, analyseMainLine.shared)
    : analyseCurrentPly;
  for (const c of ["w", "b"]) {
    const el = document.querySelector(
      `#analyse .strip .ol-clock[data-ol-clock="${c}"]`,
    );
    if (!el) continue;
    el.hidden = !has;
    if (!has) continue;
    let v = base; // before that side's first move
    for (let i = Math.min(ply, list.length) - 1; i >= 0; i--) {
      if ((i % 2 === 0) === (c === "w") && list[i] != null) {
        v = list[i];
        break;
      }
    }
    el.textContent = v == null ? "–" : fmtAnalyseClock(v);
    el.classList.toggle("running", (ply % 2 === 0) === (c === "w"));
    el.classList.toggle("low", v != null && v < 20);
  }
}

function loadAnalyseGame(
  pgn,
  orientation = "w",
  whitePlayer = "",
  blackPlayer = "",
  targetUsername = "",
) {
  const chess = new Chess();

  try {
    chess.loadPgn(pgn);
  } catch (error) {
    analyseGamesStatusEl.textContent = `Review failed: ${error.message}`;
    return;
  }

  const sanMoves = chess.history();
  if (!sanMoves.length) {
    analyseGamesStatusEl.textContent = "This game has no moves.";
    return;
  }
  {
    const h = chess.getHeaders?.() || {};
    const num = (v) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    reviewRatings = { w: num(h.WhiteElo), b: num(h.BlackElo) };
    analyseClocks = { base: null, list: [] };
    try {
      const tcm = /^(\d+)(?:\+|$)/.exec(
        String(chess.getHeaders?.().TimeControl || ""),
      );
      if (tcm) analyseClocks.base = Number(tcm[1]);
      const byFen = new Map(
        (chess.getComments?.() || []).map((c) => [c.fen, c.comment]),
      );
      analyseClocks.list = chess.history({ verbose: true }).map((m) => {
        const x = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(
          byFen.get(m.after) || "",
        );
        return x
          ? Number(x[1]) * 3600 + Number(x[2]) * 60 + Number(x[3])
          : null;
      });
    } catch {
      analyseClocks = { base: null, list: [] };
    }
  }

  cancelReview();
  const runId = reviewRunId;
  analyseEvalSeries = null;
  renderEvalGraph();
  analysePgnMeta = { white: whitePlayer, black: blackPlayer };

  analyseHistory = sanMoves;
  analyseMoveClasses = [];
  analyseMainLine = null;
  analyseGameLoaded = true;
  updateVariationBar();
  analyseOrientation = orientation;
  clearAnalyseSelection();

  document.getElementById("analyse-game-report").hidden = true;
  goToAnalysePly(0, false);

  const gamesContainer =
    document.getElementById("analyse-games-list") ||
    document.querySelector(".analyse-games-container");
  if (gamesContainer) gamesContainer.style.display = "none";

  reviewGame(sanMoves, runId, whitePlayer, blackPlayer, targetUsername).catch(
    (error) => {
      console.error("Review failed:", error);
      analyseGamesStatusEl.textContent = "Review failed.";
    },
  );
}

function renderAnalyseGamesList(items) {
  analyseGames = items;
  analyseGamesListEl.innerHTML = "";

  const gamesContainer =
    document.getElementById("analyse-games-list") ||
    document.querySelector(".analyse-games-container");
  if (gamesContainer) gamesContainer.style.display = "flex";

  if (!items.length) {
    analyseGamesListEl.innerHTML = emptyState({
      img: "bB",
      title: "No games found",
      text: "Check the username and the site (Chess.com or Lichess), or upload a PGN file instead.",
    });
  }

  items.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "analyse-game-item";

    const text = document.createElement("div");
    text.className = "analyse-game-text";

    const title = document.createElement("strong");
    title.textContent = item.title;

    const sub = document.createElement("span");
    sub.textContent = item.subtitle;

    text.append(title, sub);
    btn.append(text);

    if (item.result) {
      const badge = document.createElement("span");
      badge.className = `analyse-game-result ${item.result.toLowerCase()}`;
      badge.textContent = item.result;
      btn.append(badge);
    }

    btn.addEventListener("click", () =>
      loadAnalyseGame(
        item.pgn,
        item.orientation,
        item.white,
        item.black,
        item.username,
      ),
    );

    analyseGamesListEl.appendChild(btn);
  });
}

async function fetchChesscomGames(username) {
  const statusElement = document.getElementById("analyse-games-status");
  if (statusElement) statusElement.textContent = "";

  const user = username.trim().toLowerCase();
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user)}`;
  const archivesRes = await fetch(`${base}/games/archives`);

  if (!archivesRes.ok) {
    throw new Error(
      archivesRes.status === 404
        ? "User not found."
        : "Chess.com request failed.",
    );
  }

  const { archives } = await archivesRes.json();
  const games = [];

  for (const url of [...archives].reverse().slice(0, 3)) {
    const res = await fetch(url);
    if (!res.ok) continue;

    const data = await res.json();
    games.push(...[...data.games].reverse());

    if (games.length >= 30) break;
  }

  return games
    .filter((g) => g.pgn && g.rules === "chess")
    .slice(0, 30)
    .map((g) => {
      const isWhite = g.white.username.toLowerCase() === user;
      const me = isWhite ? g.white : g.black;
      const opp = isWhite ? g.black : g.white;
      const result =
        me.result === "win" ? "Win" : opp.result === "win" ? "Loss" : "Draw";

      return {
        title: `${g.white.username} vs ${g.black.username}`,
        subtitle: `${g.time_class} · ${new Date(g.end_time * 1000).toLocaleDateString()}`,
        result,
        speed: g.time_class,
        reason: result === "Loss" ? me.result : opp.result,
        pgn: g.pgn,
        orientation: isWhite ? "w" : "b",
        white: g.white.username,
        black: g.black.username,
        username: user,
      };
    });
}

async function fetchLichessGames(username) {
  const user = username.trim();
  const res = await fetch(
    `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=30&pgnInJson=true&moves=true&opening=true&clocks=false`,
    { headers: { Accept: "application/x-ndjson" } },
  );
  if (!res.ok) {
    throw new Error(
      res.status === 404 ? "User not found." : "Lichess request failed.",
    );
  }
  const lines = (await res.text()).split("\n").filter((l) => l.trim());
  const lower = user.toLowerCase();
  return lines
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((g) => g && g.pgn && (!g.variant || g.variant === "standard"))
    .map((g) => {
      const wName =
        g.players?.white?.user?.name ??
        (g.players?.white?.aiLevel
          ? `Stockfish ${g.players.white.aiLevel}`
          : "Anonymous");
      const bName =
        g.players?.black?.user?.name ??
        (g.players?.black?.aiLevel
          ? `Stockfish ${g.players.black.aiLevel}`
          : "Anonymous");
      const isWhite = wName.toLowerCase() === lower;
      const result = !g.winner
        ? "Draw"
        : (g.winner === "white") === isWhite
          ? "Win"
          : "Loss";
      return {
        title: `${wName} vs ${bName}`,
        subtitle: `${g.speed ?? "game"} · ${new Date(g.lastMoveAt ?? g.createdAt).toLocaleDateString()}`,
        result,
        speed: g.speed,
        reason: g.status,
        pgn: g.pgn,
        orientation: isWhite ? "w" : "b",
        white: wName,
        black: bName,
        username: lower,
      };
    });
}

document.getElementById("analyse-source")?.addEventListener("change", (e) => {
  const input = document.getElementById("chesscom-username");
  if (input)
    input.placeholder =
      e.target.value === "lichess" ? "Lichess username" : "Chess.com username";
  try {
    localStorage.setItem("azurite-source", e.target.value);
  } catch {}
});
try {
  const savedSource = localStorage.getItem("azurite-source");
  const sel = document.getElementById("analyse-source");
  if (sel && (savedSource === "lichess" || savedSource === "chesscom")) {
    sel.value = savedSource;
    sel.dispatchEvent(new Event("change"));
  }
} catch {}

document
  .getElementById("fetch-chesscom-games")
  ?.addEventListener("click", () => {
    executeFetchGames();
  });

document
  .getElementById("chesscom-username")
  ?.addEventListener("keydown", async (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      executeFetchGames();
    }
  });

// ---------------------------------------------------------------------------
// Profile report: results by colour / opening / time control from the fetched
// games, plus an engine pass (low depth) that measures where the player loses
// the most (opening / middlegame / endgame). Advice at the end (src/profile.js).
// ---------------------------------------------------------------------------
let profileItems = [];
let profileUser = "";
let profileRunId = 0;
let profileRunning = false;
let profileKey = "";

function setProfileItems(items, username) {
  profileItems = items.filter((i) => i.orientation);
  profileUser = username;
  const box = document.getElementById("profile-report");
  if (box) box.hidden = true;
  syncProfileButton();
}

// The report button works as soon as a username is typed (games are fetched
// automatically when needed).
function syncProfileButton() {
  const btn = document.getElementById("profile-report-btn");
  const name = document.getElementById("chesscom-username")?.value.trim();
  if (btn) btn.disabled = !name || profileRunning;
}
document
  .getElementById("chesscom-username")
  ?.addEventListener("input", syncProfileButton);

function profileNonPawnMaterial(fen) {
  const board = fen.split(" ")[0];
  let sum = 0;
  for (const ch of board) {
    const v = { n: 3, b: 3, r: 5, q: 9 }[ch.toLowerCase()];
    if (v) sum += v;
  }
  return sum;
}

// Engine pass over one game; returns the player's own moves with their losses.
async function profileAnalyseGame(item, depth, isCancelled) {
  const chess = new Chess();
  try {
    chess.loadPgn(item.pgn);
  } catch {
    return null;
  }
  const san = chess.history();
  if (san.length < 8) return null;
  const replay = new Chess();
  const fens = [replay.fen()];
  const infos = [];
  for (const m of san) {
    const fenBefore = replay.fen();
    const mv = replay.move(m);
    infos.push({
      color: mv.color,
      fullmove: Number(fenBefore.split(" ")[5]) || 1,
      npm: profileNonPawnMaterial(fenBefore),
    });
    fens.push(replay.fen());
  }
  const evals = await Promise.all(
    fens.map((fen) => {
      const pos = new Chess(fen);
      if (pos.isCheckmate())
        return Promise.resolve({ cp: pos.turn() === "w" ? -3000 : 3000 });
      if (pos.isDraw()) return Promise.resolve({ cp: 0 });
      return runEvaluation(fen, depth, isCancelled);
    }),
  );
  if (isCancelled() || evals.some((e) => !e)) return null;
  const mine = item.orientation === "b" ? "b" : "w";
  const plies = [];
  infos.forEach((inf, i) => {
    if (inf.color !== mine) return;
    const sign = mine === "w" ? 1 : -1;
    const loss = Math.max(
      0,
      winPercent(sign * evals[i].cp) - winPercent(sign * evals[i + 1].cp),
    );
    const cls =
      loss > 20
        ? "blunder"
        : loss > 10
          ? "mistake"
          : loss > 5
            ? "inaccuracy"
            : "ok";
    plies.push({ phase: phaseOf(inf.fullmove, inf.npm), loss, cls });
  });
  return { plies };
}

function profileEsc(t) {
  return String(t).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

function renderProfileReport(res, mv, advice) {
  const box = document.getElementById("profile-report");
  if (!box) return;
  const sc = (t) => {
    const n = t.w + t.d + t.l;
    return n ? Math.round(((t.w + t.d * 0.5) / n) * 100) : 0;
  };
  const wdl = (t) => `${t.w}W ${t.d}D ${t.l}L`;
  const phaseNames = {
    opening: "Opening",
    middlegame: "Middlegame",
    endgame: "Endgame",
  };
  const scoreCls = (p) => (p >= 60 ? "good" : p >= 45 ? "mid" : "bad");
  const stat = (big, label, sub, p) =>
    `<div class="pr-card ${p === undefined ? "" : scoreCls(p)}"><b>${big}</b><span class="pr-label">${label}</span><span class="pr-sub">${sub}</span></div>`;
  const openingTable = (title, list) => `
    <section class="pr-section">
      <h4>${title}</h4>
      <table class="pr-open">
        <thead><tr><th>Opening</th><th><span class="lg">Games</span><span class="sm">G</span></th><th>W/D/L</th><th><span class="lg">Score</span><span class="sm">%</span></th></tr></thead>
        <tbody>${
          list
            .slice(0, 5)
            .map(
              (o) =>
                `<tr><td>${profileEsc(o.name)}</td><td>${o.games}</td><td>${o.w}/${o.d}/${o.l}</td><td class="pr-score ${scoreCls(o.score * 100)}">${Math.round(o.score * 100)}%</td></tr>`,
            )
            .join("") || `<tr><td colspan="4">No games</td></tr>`
        }</tbody>
      </table>
    </section>`;
  const phaseTable = mv
    ? `<section class="pr-section">
        <h4>Game phases <small>engine · ${mv.games} games</small></h4>
        <table class="pr-phase">
          <thead><tr><th>Phase</th><th>Moves</th><th><span class="lg">Accuracy</span><span class="sm">Acc.</span></th><th><span class="lg">Mistakes / game</span><span class="sm">Err/game</span></th></tr></thead>
          <tbody>${Object.entries(mv.phases)
            .map(([k, p]) => {
              const acc = p.moves ? Math.round(moveAccuracy(p.avgLoss)) : null;
              return `<tr><td>${phaseNames[k]}</td><td>${p.moves}</td><td class="pr-score ${acc === null ? "" : scoreCls(acc - 30)}">${acc === null ? "–" : acc + "%"}</td><td>${p.moves ? p.bigPerGame.toFixed(1) : "–"}</td></tr>`;
            })
            .join("")}</tbody>
        </table>
      </section>`
    : "";
  box.innerHTML = `
    <button type="button" class="pr-close" aria-label="Close report">×</button>
    <h3>Profile report <small>${profileEsc(profileUser)}</small></h3>
    <div class="pr-cards">
      ${stat(res.games, "Games", `${res.all.w}W · ${res.all.d}D · ${res.all.l}L`)}
      ${stat(sc(res.all) + "%", "Score", "overall", sc(res.all))}
      ${stat(sc(res.byColor.w) + "%", "As White", wdl(res.byColor.w), sc(res.byColor.w))}
      ${stat(sc(res.byColor.b) + "%", "As Black", wdl(res.byColor.b), sc(res.byColor.b))}
    </div>
    ${
      res.bySpeed.length
        ? `<section class="pr-section"><h4>Time controls</h4><div class="pr-chips">${res.bySpeed.map((x) => `<span class="pr-chip">${profileEsc(x.name)} <b class="${scoreCls(x.score * 100)}">${Math.round(x.score * 100)}%</b> <i>${x.games} games</i></span>`).join("")}</div></section>`
        : ""
    }
    <div class="pr-grid">
      ${openingTable("White openings", res.openings.w)}
      ${openingTable("Black openings", res.openings.b)}
    </div>
    ${phaseTable}
    <section class="pr-section">
      <h4>What to work on</h4>
      <ol class="pr-advice">${advice.map((a) => `<li>${profileEsc(a.text)}</li>`).join("")}</ol>
    </section>`;
  box.hidden = false;
  box.querySelector(".pr-close")?.addEventListener("click", () => {
    box.hidden = true;
  });
}

async function runProfileReport() {
  const btn = document.getElementById("profile-report-btn");
  const status = document.getElementById("profile-report-status");
  const count = Number(document.getElementById("profile-count")?.value) || 0;
  const username =
    document.getElementById("chesscom-username")?.value.trim() || "";
  if (!username) return;

  const runId = ++profileRunId;
  const isCancelled = () => runId !== profileRunId;
  profileRunning = true;
  syncProfileButton();

  try {
    const source = document.getElementById("analyse-source")?.value;
    const key = `${source}:${username.toLowerCase()}`;
    if (!profileItems.length || profileKey !== key) {
      if (status) status.textContent = "Fetching games…";
      const items =
        source === "lichess"
          ? await fetchLichessGames(username)
          : await fetchChesscomGames(username);
      renderAnalyseGamesList(items);
      analyseGamesStatusEl.textContent = items.length
        ? `${items.length} games found. Click one to analyse.`
        : "No games found.";
      setProfileItems(items, username);
      profileKey = key;
    }
  } catch (e) {
    if (status) status.textContent = e.message;
    profileRunning = false;
    syncProfileButton();
    return;
  }
  if (!profileItems.length) {
    if (status) status.textContent = "No games found.";
    profileRunning = false;
    syncProfileButton();
    return;
  }

  const res = summarizeResults(profileItems);
  let mv = null;
  const depth = Math.min(reviewDepth(), 10);
  const pool = profileItems.slice(0, count);
  const done = [];
  try {
    for (let i = 0; i < pool.length; i++) {
      if (isCancelled()) return;
      if (status)
        status.textContent = `Analysing games… ${i + 1}/${pool.length}`;
      const g = await profileAnalyseGame(pool[i], depth, isCancelled);
      if (g) done.push(g);
    }
    if (done.length) mv = summarizeMoves(done);
    renderProfileReport(res, mv, buildAdvice(res, mv));
    track("profile");
    if (status) status.textContent = "";
  } catch (e) {
    if (status) status.textContent = `Report failed: ${e.message}`;
  } finally {
    profileRunning = false;
    syncProfileButton();
  }
}

document
  .getElementById("profile-report-btn")
  ?.addEventListener("click", runProfileReport);

async function executeFetchGames() {
  const usernameInput = document.getElementById("chesscom-username");
  const fetchButton = document.getElementById("fetch-chesscom-games");
  const username = usernameInput ? usernameInput.value : "";

  if (!username.trim()) return;

  analyseGamesStatusEl.textContent = "Loading games…";
  analyseGamesListEl.innerHTML = "";

  if (fetchButton) fetchButton.classList.add("fetch-loading");

  try {
    const source = document.getElementById("analyse-source")?.value;
    const items =
      source === "lichess"
        ? await fetchLichessGames(username)
        : await fetchChesscomGames(username);
    analyseGamesStatusEl.textContent = items.length
      ? `${items.length} games found. Click one to analyse.`
      : "No games found.";

    renderAnalyseGamesList(items);
    setProfileItems(items, username);
    profileKey = `${source}:${username.trim().toLowerCase()}`;
  } catch (error) {
    analyseGamesStatusEl.textContent = error.message;
  } finally {
    if (fetchButton) fetchButton.classList.remove("fetch-loading");
  }
}

analysePgnFileEl?.addEventListener("change", async () => {
  const file = analysePgnFileEl.files[0];
  if (!file) return;

  const text = await file.text();
  const items = splitGames(text).map((g, index) => {
    const h = g.headers;
    const headerText = Object.entries(h)
      .map(([k, v]) => `[${k} "${v.replace(/(["\\])/g, "\\$1")}"]`)
      .join("\n");

    return {
      title: `${h.White ?? "?"} vs ${h.Black ?? "?"}`,
      subtitle: `${h.Result ?? "*"} · ${h.Date ?? `Game ${index + 1}`}`,
      pgn: `${headerText}\n\n${g.movetext}`,
      orientation: "w",
    };
  });

  analyseGamesStatusEl.textContent = items.length
    ? `${items.length} games found. Click one to analyse.`
    : "No games found in this file.";

  renderAnalyseGamesList(items);
  analysePgnFileEl.value = "";
});

function getMaterial(position) {
  const counts = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };

  position
    .board()
    .flat()
    .forEach((piece) => {
      if (piece && piece.type !== "k") counts[piece.color][piece.type]++;
    });

  const ahead = { w: [], b: [] };
  let net = 0;

  for (const type of DISPLAY_ORDER) {
    const diff = counts.w[type] - counts.b[type];
    net += diff * PIECE_VALUES[type];

    for (let i = 0; i < Math.abs(diff); i++) {
      if (diff > 0) ahead.w.push({ type, color: "b" });
      else ahead.b.push({ type, color: "w" });
    }
  }

  return { ahead, net };
}

function renderStrip(el, color, material) {
  el.innerHTML = "";

  const capturedEl = document.createElement("span");
  capturedEl.className = "strip-captured";
  material.ahead[color].forEach(({ type, color: pieceColor }) => {
    capturedEl.appendChild(createPieceEl(pieceColor, type));
  });
  el.appendChild(capturedEl);

  const advantage = color === "w" ? material.net : -material.net;
  if (advantage > 0) {
    const advEl = document.createElement("span");
    advEl.className = "strip-advantage";
    advEl.textContent = `+${advantage}`;
    el.appendChild(advEl);
  }
}

function renderStrips() {
  const material = getMaterial(view);
  const bottomColor = orientation;
  const topColor = orientation === "w" ? "b" : "w";

  renderStrip(stripBottomEl, bottomColor, material);
  renderStrip(stripTopEl, topColor, material);
  if (onlineOn())
    online.decorateStrips(stripTopEl, stripBottomEl, topColor, bottomColor);
}

// ==========================================
// LICHESS PUZZLE MOTORU & TAHTA RENDER (GÜNCELLENDİ)
// ==========================================
let isPuzzleMistakeState = false;
let puzzleScoreRecorded = false;
let puzzleCorrectSquares = [];
let puzzleCorrectTimer = null;

// Hamle gezinme: puzzleViewPly === null -> canlı pozisyon, sayı -> o hamleye kadar olan pozisyon
function getPuzzleDisplayGame() {
  if (puzzleViewPly === null) return puzzleGame;
  const sanMoves = puzzleGame.history();
  if (puzzleViewPly >= sanMoves.length) return puzzleGame;

  const viewGame = new Chess();
  for (let i = 0; i < puzzleViewPly; i++) viewGame.move(sanMoves[i]);
  return viewGame;
}

function goToPuzzlePly(ply) {
  if (!currentPuzzle || isPuzzleMistakeState) return;

  const verboseHistory = puzzleGame.history({ verbose: true });
  const total = verboseHistory.length;
  const previous = puzzleViewPly ?? total;
  const target = Math.max(0, Math.min(ply, total));
  if (target === previous) return;

  puzzleViewPly = target >= total ? null : target;
  puzzleSelectedSquare = null;
  puzzleLegalMoves = [];

  // Sadece tek adım ileri giderken animasyon + ses
  const stepForward = target === previous + 1;
  if (Math.abs(target - previous) === 1) {
    const moved = stepForward
      ? verboseHistory[target - 1]
      : verboseHistory[previous - 1];
    if (moved) playSoundForMove(moved);
  }

  if (stepForward) {
    renderPuzzleBoard(true);
  } else if (target === previous - 1) {
    // geri adım: taş to -> from karesine geri kayar
    const undone = verboseHistory[previous - 1];
    renderPuzzleBoard({ from: undone.to, to: undone.from });
  } else {
    renderPuzzleBoard(false);
  }
  renderPuzzleMoves();
}

// Klavye: oklar ile puzzle hamlelerinde gezinme
window.addEventListener("keydown", (e) => {
  const puzzlesPage = document.getElementById("puzzles");
  if (!puzzlesPage || puzzlesPage.hidden) return;
  if (
    puzzleDrag ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
  ) {
    return;
  }

  const total = puzzleGame.history().length;
  const current = puzzleViewPly ?? total;

  if (e.key === "ArrowLeft") {
    e.preventDefault();
    goToPuzzlePly(current - 1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    goToPuzzlePly(current + 1);
  } else if (e.key === "ArrowUp" || e.key === "Home") {
    e.preventDefault();
    goToPuzzlePly(0);
  } else if (e.key === "ArrowDown" || e.key === "End") {
    e.preventDefault();
    goToPuzzlePly(total);
  }
});

function renderPuzzleBoard(animate = false) {
  if (!puzzleBoardEl) return;

  const displayGame = getPuzzleDisplayGame();
  const isViewing = puzzleViewPly !== null;
  const history = displayGame.history({ verbose: true });
  const lastMove = history[history.length - 1];

  const customAnim = typeof animate === "object" && animate !== null;
  const shouldAnimate = animate === true || customAnim;
  let oldPieceRect = null;
  const animMove = customAnim ? animate : shouldAnimate ? lastMove : null;

  if (shouldAnimate && animMove && animMove.from) {
    const fromSquare = puzzleBoardEl.querySelector(
      `[data-square="${animMove.from}"]`,
    );
    const oldPiece = fromSquare?.querySelector(".piece");
    if (oldPiece) oldPieceRect = oldPiece.getBoundingClientRect();
  }

  const __out = patchTarget(puzzleBoardEl);

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const squareName =
        puzzleOrientation === "w"
          ? FILES[col] + (8 - row)
          : FILES[7 - col] + (row + 1);

      const fileIndex = FILES.indexOf(squareName[0]);
      const rankNumber = Number(squareName[1]);

      const square = document.createElement("div");
      square.className =
        "square " + ((fileIndex + rankNumber) % 2 === 0 ? "light" : "dark");
      square.dataset.square = squareName;

      if (puzzleCorrectSquares.includes(squareName)) {
        square.classList.add("puzzle-correct");
      }
      if (
        puzzlePremQ.id === puzzleLoadId &&
        pmHas(puzzlePremQ.list, squareName)
      ) {
        square.classList.add("premove");
      }

      if (
        lastMove &&
        (squareName === lastMove.from || squareName === lastMove.to)
      ) {
        square.classList.add("last-move");
      }

      if (!isViewing && puzzleSelectedSquare === squareName) {
        square.classList.add("selected");
      }

      if (!isPuzzleMistakeState && !isViewing) {
        const legalMove = puzzleLegalMoves.find((m) => m.to === squareName);
        if (legalMove) {
          square.classList.add("legal");
          if (legalMove.captured) square.classList.add("capture");
        }
      }

      const piece = displayGame.get(squareName);
      if (piece) {
        const pieceEl = pieceNode(piece.color, piece.type);
        if (!shouldAnimate) {
          pieceEl.style.transition = "none";
          pieceEl.style.transform = "none";
        }
        square.appendChild(pieceEl);
      }

      if (col === 0) addCoord(square, "rank", squareName[1]);
      if (row === 7) addCoord(square, "file", squareName[0]);

      __out.appendChild(square);
    }
  }
  patchDone(puzzleBoardEl, __out);

  if (shouldAnimate && animMove && oldPieceRect && animMove.to) {
    const toSquare = puzzleBoardEl.querySelector(
      `[data-square="${animMove.to}"]`,
    );
    const newPiece = toSquare?.querySelector(".piece");

    if (newPiece) {
      const newRect = newPiece.getBoundingClientRect();
      const deltaX = oldPieceRect.left - newRect.left;
      const deltaY = oldPieceRect.top - newRect.top;

      newPiece.style.transition = "none";
      newPiece.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
      newPiece.offsetHeight;

      requestAnimationFrame(() => {
        newPiece.style.transition = animTransition();
        newPiece.style.transform = "translate(0, 0)";
      });
    }
  }
}

function renderRepertoireStrips(position) {
  const material = getMaterial(position);
  const bottomColor = repOrientation;
  const topColor = repOrientation === "w" ? "b" : "w";
  renderStrip(repStripBottomEl, bottomColor, material);
  renderStrip(repStripTopEl, topColor, material);
}

function syncView() {
  const moves = game.history();
  const total = moves.length;

  if (viewPly === null || viewPly >= total) {
    viewPly = null;
    return game;
  }

  const currentView = new Chess();
  for (let i = 0; i < viewPly; i++) {
    currentView.move(moves[i]);
  }
  return currentView;
}

function update(animate = true) {
  renderSrsSummary();
  view = syncView();

  const showAnalysis =
    !document.querySelector("#play").hidden &&
    !lesson &&
    !trainMode &&
    !botPageOpen &&
    !onlineOn();

  if (analysisPanel) analysisPanel.hidden = !showAnalysis;

  if (showAnalysis || (botPageOpen && botOpts().eval)) {
    requestEngineEvaluation(view.fen(), "play");
  } else {
    if (analysisLinesEl) {
      analysisLinesEl.classList.remove("stale");
      analysisLinesEl.textContent = "";
    }
    if (analysisStatusEl)
      analysisStatusEl.textContent = "Analysis is available in normal Play.";
  }

  renderBoard(animate);
  renderStrips();
  renderStatus();
  if (onlineOn()) online.paintStatus();
  renderOpening();
  renderRepertoire();
  renderMoves();
  renderRepLibrary();
  renderDrillAlternatives();
  renderDrillCompleteOverlay();
  renderLearnPanel();

  if (drill) {
    const animateDrill = drillAnimateNext;
    drillAnimateNext = false;
    renderRepertoireBoard(animateDrill);
  }
}

function clearSelection() {
  selectedSquare = null;
  legalMoves = [];
}

function playMove(from, to, promotion = "q", byDrill = false, animate = true) {
  const pctx = byDrill ? null : playPremoveCtx();
  if (pctx) {
    // Rakip sırasındayken yapılan hamle: ön hamle olarak sıraya alınır
    pmQueue(pctx.list, from, to, promotion);
    clearSelection();
    renderBoard();
    return;
  }
  if (onlineOn() && !byDrill && !online.canMove()) return;
  if (
    botPageOpen &&
    !byDrill &&
    (!bot || bot.over || bot.thinking || game.turn() !== bot.humanColor)
  )
    return;
  if (botPageOpen) drillHintSquares = [];
  if (lesson && !byDrill) {
    const expectedMove = lesson.variation.moves[lesson.index];
    if (!expectedMove) return;

    // Learn: the next part stays locked until "Next part" is pressed
    if (
      !trainMode &&
      lesson.partGate != null &&
      lesson.index >= lesson.partGate
    ) {
      const gk = trainParts(lesson.variation.moves.length).findIndex(
        ([, to]) => to === lesson.partGate,
      );
      if (gk >= 0) openLearnPartOverlay(gk, true);
      return;
    }

    if (trainMode) {
      if (trainPhase !== "your-move") return;

      const move = game.move({ from, to, promotion });
      if (!move) return;
      viewPly = null;
      clearSelection();

      if (move.from !== expectedMove.from || move.to !== expectedMove.to) {
        handleTrainMistake(expectedMove, move);
        return;
      }
      playSound("promote", 2);

      if (trainMistakeCount === 0) {
        recordPly(
          lesson.opening,
          lesson.variation,
          expectedMove.ply,
          expectedMove.san,
          true,
        );
      }

      lesson.index++;
      trainCorrectSquares = [move.from, move.to];

      clearTimeout(trainCorrectTimer);
      trainCorrectTimer = setTimeout(() => {
        trainCorrectSquares = [];
        update(false);
      }, 350);

      trainCorrectMoves++;
      trainMistakeCount = 0;
      trainHintShown = false;
      trainHintSquares = [];

      update(animate);
      continueTrain();
      return;
    }

    const expected = game.move(expectedMove.san, { sloppy: true });
    if (expected) {
      game.undo();
      if (expected.from !== from || expected.to !== to) {
        playSound("move");
        return;
      }
    } else {
      return;
    }
  }

  const target = game.get(to);
  const move = game.move({ from, to, promotion });
  if (!move) return;
  viewPly = null;

  if (game.isCheckmate()) playSound("gameover");
  else if (game.inCheck()) playSound("check");
  else if (move.flags.includes("k") || move.flags.includes("q"))
    playSound("castle");
  else if (move.flags.includes("p")) playSound("promote");
  else if (target || move.flags.includes("e")) playSound("capture");
  else playSound("move");

  if (lesson && !trainMode) {
    lesson.index++;
    const nextMove = lesson.variation.moves[lesson.index];
    learnHintMove = nextMove ? { from: nextMove.from, to: nextMove.to } : null;
  }

  clearSelection();
  update(animate);

  if (lesson) {
    requestEngineEvaluation(game.fen(), "play");
  }

  if (lesson && !trainMode && lesson.index < lesson.variation.moves.length) {
    const parts = trainParts(lesson.variation.moves.length);
    const k = parts.findIndex(([, to]) => to === lesson.index);
    if (k >= 0 && k < parts.length - 1) {
      lesson.partShown ||= new Set();
      if (!lesson.partShown.has(k) || lesson.partGate === parts[k][1])
        openLearnPartOverlay(k, lesson.partShown.has(k));
    }
  }

  if (lesson && lesson.index >= lesson.variation.moves.length) {
    lesson.overlayMode = "line";
    if (!trainMode && !lesson.learnSessionRecorded) {
      recordLearn(lesson.opening, lesson.variation);
      lesson.learnSessionRecorded = true;
      track("learn");
      renderProfileProgress();
    }
    const message = document.getElementById("learn-complete-message");
    message.innerHTML = `You've completed <span class="completed-variation">${lesson.variation.name}</span>!`;

    const overlay = document.getElementById("learn-complete-overlay");
    playSound("promote");
    overlay.hidden = true;
    clearTimeout(learnCompleteTimer);

    learnCompleteTimer = setTimeout(() => {
      if (lesson && lesson.index >= lesson.variation.moves.length) {
        if (trainMode) renderLearnTrainCompleteStats();
        updateLineCompleteButtons();
        overlay.hidden = false;
      }
    }, 400);
  }

  if (drill) {
    if (byDrill) advanceDrill();
    else onDrillMove(move);
  }

  if (bot) botAfterMove();
  if (onlineOn() && !byDrill) online.afterMove(move);
}

function handleTrainMistake(expectedMove, playedMove) {
  if (lesson?.premoves) lesson.premoves.length = 0;
  trainPhase = "mistake";
  trainMistakeCount++;
  trainTotalMistakes++;
  if (trainMistakeCount === 1) {
    lesson.mistakes?.add(expectedMove.ply);
    recordPly(
      lesson.opening,
      lesson.variation,
      expectedMove.ply,
      expectedMove.san,
      false,
    );
  }
  playSound("gameover", 2);

  trainHintSquares =
    trainMistakeCount === 1
      ? [expectedMove.from]
      : [expectedMove.from, expectedMove.to];

  const boardWrap = boardEl.closest(".board-wrap");
  if (boardWrap) {
    boardWrap.classList.remove("board-shake");
    void boardWrap.offsetWidth;
    boardWrap.classList.add("board-shake");
  }

  update(false);

  clearTimeout(trainMistakeTimer);
  trainMistakeTimer = setTimeout(() => {
    if (!trainMode || trainPhase !== "mistake") return;

    game.undo();
    trainPhase = "your-move";
    clearSelection();
    update(false);

    if (boardWrap) boardWrap.classList.remove("board-shake");
    trainMistakeTimer = null;
  }, 650);
}

function continueTrain() {
  if (!trainMode || !lesson || !lesson.variation) return;

  const moves = lesson.variation.moves;

  if (lesson.index >= trainEnd()) {
    if (!lesson.trainSessionRecorded) {
      const total = trainCorrectMoves + trainTotalMistakes;
      const accuracy = total > 0 ? (trainCorrectMoves / total) * 100 : 100;
      const progressBefore = progressOf(lesson.opening, lesson.variation);
      recordTrain(
        lesson.opening,
        lesson.variation,
        accuracy,
        trainTotalMistakes,
      );
      checkMastery(lesson.opening, lesson.variation, progressBefore);
      lesson.trainSessionRecorded = true;
      renderProfileProgress();
    }

    // Hata yapılan hamlelere dön: o pozisyonlar tek tek doğru oynanana kadar tekrar edilir
    if (!lesson.fixing && lesson.mistakes?.size) {
      lesson.fixing = true;
      lesson.fixQueue = [...lesson.mistakes].sort((a, b) => a - b);
      lesson.fixTotal = lesson.fixQueue.length;
      // Hataları birden ekrana atmak yerine önce ne olacağını açıkla
      showTrainFixIntro();
      return;
    }
    if (lesson.fixQueue?.length) {
      // Önceki hata düzeltildi: kısa bir "Doğru!" molası, sonra sıradaki hata
      trainPhase = "fix-wait";
      renderLearnPanel();
      clearTimeout(trainOpponentTimer);
      trainOpponentTimer = setTimeout(() => {
        if (!trainMode || !lesson || trainPhase !== "fix-wait") return;
        startTrainFix(lesson.fixQueue.shift());
      }, 1100);
      return;
    }

    const allParts = trainParts(moves.length);
    const cumK = lesson.trainCumulative ? lesson.trainCumulativePart : -1;
    if (cumK >= 0 && cumK < allParts.length - 1) {
      trainPhase = "complete";
      setPartOverlay("train-part", cumK);
      playSound("promote", 0.5);
      const pov = document.getElementById("learn-complete-overlay");
      pov.hidden = true;
      clearTimeout(learnCompleteTimer);
      learnCompleteTimer = setTimeout(() => {
        if (trainMode && trainPhase === "complete") {
          renderLearnTrainCompleteStats();
          updateLineCompleteButtons();
          pov.hidden = false;
        }
      }, 400);
      renderLearnPanel();
      return;
    }
    if (lesson.trainCumulative) {
      // the last part includes everything: this was the whole line
      lesson.trainCumulative = false;
      lesson.partIdx = -1;
    }
    lesson.overlayMode = "line";

    trainPhase = "complete";

    const message = document.getElementById("learn-complete-message");
    message.innerHTML = lesson.reviewDrill
      ? `Weak moves drilled in <span class="completed-variation">${lesson.variation.name}</span>. Every correct answer lowers their mistake count.`
      : `You've completed <span class="completed-variation">${lesson.variation.name}</span>!` +
        (lesson.fixTotal
          ? `<br>You also fixed ${lesson.fixTotal} mistake${lesson.fixTotal === 1 ? "" : "s"} during the review.`
          : "");

    playSound("promote", 0.5);

    const overlay = document.getElementById("learn-complete-overlay");
    overlay.hidden = true;
    if (!lesson.trainXpAwarded) {
      lesson.trainXpAwarded = true;
      track("train");
    }
    if (!lesson.reviewEmitted) {
      lesson.reviewEmitted = true;
      window.dispatchEvent(
        new CustomEvent("cxess:train-finished", {
          detail: {
            oid: lesson.opening.id || lesson.opening.name,
            vid: lesson.variation.id || lesson.variation.name,
          },
        }),
      );
    }

    clearTimeout(learnCompleteTimer);
    learnCompleteTimer = setTimeout(() => {
      if (trainMode && trainPhase === "complete") {
        renderLearnTrainCompleteStats();
        updateLineCompleteButtons();
        overlay.hidden = false;
      }
    }, 400);
    renderLearnPanel();
    return;
  }

  if (game.turn() !== lesson.opening.color[0]) {
    trainPhase = "opponent";

    clearTimeout(trainOpponentTimer);
    trainOpponentTimer = setTimeout(() => {
      if (!trainMode || !lesson || trainPhase !== "opponent") return;

      const moveData = moves[lesson.index];
      if (!moveData) return;

      const move = game.move({
        from: moveData.from,
        to: moveData.to,
        promotion: moveData.promotion || "q",
      });

      if (!move) return;

      lesson.index++;
      playSound(move.captured ? "capture" : "move");

      trainPhase = "your-move";
      trainHintShown = false;
      trainHintSquares = [];

      update(false);
      requestEngineEvaluation(game.fen(), "play");
      continueTrain();
      if (trainPhase === "your-move") playRunPremove(lesson?.premoves);
    }, 500);

    renderLearnPanel();
    return;
  }

  trainPhase = "your-move";
  renderLearnPanel();
}

boardEl?.addEventListener("pointerdown", (e) => {
  const pm = playPremoveCtx();
  if (onlineOn() && !online.canMove() && !pm) return;
  if (
    botPageOpen &&
    (!bot || bot.over || (game.turn() !== bot.humanColor && !pm))
  )
    return;
  const turnGame = pm ? pmSim(game, pm.color, pm.list) : game;
  if (!turnGame) return;
  if (lesson && !trainMode) return;
  if (trainMode && trainPhase !== "your-move" && !pm) return;
  if (e.button !== 0 || drag) return;
  if (viewPly !== null) return;
  if (drill && drill.phase !== "your-move") return;

  const name = squareFromPoint(e.clientX, e.clientY);
  if (!name) return;
  e.preventDefault();

  if (selectedSquare && legalMoves.some((m) => m.to === name)) {
    const fromSq = selectedSquare;
    if (pm && pmIsConditionalTarget(turnGame, name, pm.color, fromSq)) {
      playMove(fromSq, name, "q");
    } else {
      pickPromotion(turnGame, fromSq, name).then((p) => {
        if (p) playMove(fromSq, name, p);
        else renderBoard();
      });
    }
    return;
  }

  const piece = turnGame.get(name);
  if (piece && piece.color === turnGame.turn()) {
    const wasSelected = selectedSquare === name;
    selectedSquare = name;
    legalMoves = pm
      ? pmMoves(turnGame, name)
      : turnGame.moves({ square: name, verbose: true });
    renderBoard();

    drag = {
      from: name,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      wasSelected,
      ghost: null,
      size: 0,
    };
    return;
  }

  if (pm) pm.list.length = 0; // boş kareye tıklamak ön hamleleri iptal eder
  clearSelection();
  renderBoard();
});

window.addEventListener("pointermove", (e) => {
  if (!drag) return;

  if (!drag.moved) {
    const distance = Math.hypot(
      e.clientX - drag.startX,
      e.clientY - drag.startY,
    );
    if (distance < DRAG_THRESHOLD) return;
    startDrag();
  }

  moveGhost(e.clientX, e.clientY);
  updateHover(squareFromPoint(e.clientX, e.clientY));
});

window.addEventListener("pointerup", (e) => endDrag(e));
window.addEventListener("pointercancel", (e) => endDrag(e, true));

drillStopBtn?.addEventListener("click", () => {
  const isRepertoireDrill = !!drill?.rep;
  endDrill();

  if (isRepertoireDrill) {
    drillGame.reset();
    repertoireGame.reset();
    repViewPly = null;
    repSelectedSquare = null;
    repLegalMoves = [];
    drillHintSquares = [];
    updateRepertoirePage(false);
  } else {
    game.reset();
    viewPly = null;
    drillHintSquares = [];
    clearSelection();
    update();
  }

  renderDrillCompleteOverlay();
});

drillContinueBtn?.addEventListener("click", () => {
  if (!drill) return;
  const rep = drill.rep;
  const availableLines = getAvailableDrillLines(rep);
  const nextLine = availableLines.find(
    (line) => !completedDrillLines.has(getLineId(line)),
  );

  if (!nextLine) {
    drillCompleteStats.textContent = "All lines completed! Great work.";
    drillContinueBtn.hidden = true;
    return;
  }

  drillLinePath = nextLine;
  startDrill();
});

function startRepDrag() {
  repDrag.moved = true;
  const size = repBoardEl.getBoundingClientRect().width / 8;
  const ghost = createPieceEl(
    repDrag.piece.color,
    repDrag.piece.type,
    "drag-ghost",
  );

  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  document.body.appendChild(ghost);

  repDrag.ghost = ghost;
  repDrag.size = size;

  const origin = repBoardEl.querySelector(
    `[data-square="${repDrag.from}"] .piece`,
  );
  if (origin) origin.classList.add("dragging");
}

function moveRepGhost(x, y) {
  if (!repDrag?.ghost) return;
  repDrag.ghost.style.left = `${x - repDrag.size / 2}px`;
  repDrag.ghost.style.top = `${y - repDrag.size / 2}px`;
}

function setRepHover(name, active) {
  if (!name) return;
  const square = repBoardEl.querySelector(`[data-square="${name}"]`);
  if (square) square.classList.toggle("drag-over", active);
}

function updateRepHover(name) {
  if (name === repHoverSquare) return;
  setRepHover(repHoverSquare, false);
  repHoverSquare = name;
  setRepHover(name, true);
}

function startDrag() {
  drag.moved = true;
  const size = boardEl.getBoundingClientRect().width / 8;
  const ghost = createPieceEl(drag.piece.color, drag.piece.type, "drag-ghost");
  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  document.body.appendChild(ghost);

  drag.ghost = ghost;
  drag.size = size;

  const origin = boardEl.querySelector(`[data-square="${drag.from}"] .piece`);
  if (origin) origin.classList.add("dragging");
}

function moveGhost(x, y) {
  drag.ghost.style.left = `${x - drag.size / 2}px`;
  drag.ghost.style.top = `${y - drag.size / 2}px`;
}

function setHover(name, on) {
  if (!name) return;
  const el = boardEl.querySelector(`[data-square="${name}"]`);
  if (el) el.classList.toggle("drag-over", on);
}

function updateHover(name) {
  if (name === hoverSquare) return;
  setHover(hoverSquare, false);
  hoverSquare = name;
  setHover(name, true);
}

function endDrag(e, cancelled = false) {
  if (trainMode && trainPhase !== "your-move" && !playPremoveCtx()) return;
  if (!drag) return;

  const { from, moved, wasSelected, ghost } = drag;
  if (ghost) ghost.remove();
  setHover(hoverSquare, false);
  hoverSquare = null;
  drag = null;

  if (!moved) {
    if (wasSelected) clearSelection();
    renderBoard();
    return;
  }

  const target = cancelled ? null : squareFromPoint(e.clientX, e.clientY);
  if (target && legalMoves.some((m) => m.to === target)) {
    const pc = playPremoveCtx();
    const pg = pc ? pmSim(game, pc.color, pc.list) : game;
    if (pc && pmIsConditionalTarget(pg || game, target, pc.color, from)) {
      playMove(from, target, "q", false, false);
    } else {
      pickPromotion(pg || game, from, target).then((p) => {
        if (p) playMove(from, target, p, false, false);
        else renderBoard();
      });
    }
    return;
  }

  if (target !== from) clearSelection();
  renderBoard();
}

movesEl?.addEventListener("click", (e) => {
  const moveEl = e.target.closest(".move");
  if (!moveEl) return;
  goToPly(Number(moveEl.dataset.ply));
});

document.getElementById("play-nav-first")?.addEventListener("click", () => {
  goToPlyAnimated(0);
});
document.getElementById("play-nav-prev")?.addEventListener("click", () => {
  const sanMoves = game.history();
  const current = viewPly ?? sanMoves.length;
  if (current > 0) goToPlyAnimated(current - 1);
});
document.getElementById("play-nav-next")?.addEventListener("click", () => {
  const sanMoves = game.history();
  const current = viewPly ?? sanMoves.length;
  if (current < sanMoves.length) goToPlyAnimated(current + 1);
});
document.getElementById("play-nav-last")?.addEventListener("click", () => {
  const sanMoves = game.history();
  goToPlyAnimated(sanMoves.length);
});

function goToPlyAnimated(ply) {
  const sanMoves = game.history();
  const total = sanMoves.length;

  if (total === 0 || ply < 0 || ply > total) return;
  const previousPly = viewPly ?? total;
  if (ply === previousPly) return;

  const tempGame = new Chess();
  let lastPlayed = null;
  for (let i = 0; i < ply; i++) {
    lastPlayed = tempGame.move(sanMoves[i]);
  }

  let animation = false;
  if (ply === previousPly + 1 && lastPlayed) {
    animation = { from: lastPlayed.from, to: lastPlayed.to };
    playSoundForMove(lastPlayed);
  } else if (ply === previousPly - 1) {
    const undoneGame = new Chess();
    for (let i = 0; i < previousPly; i++) undoneGame.move(sanMoves[i]);
    const m = undoneGame.undo();
    if (m) {
      animation = { from: m.to, to: m.from };
      playSoundForMove(m);
    }
  }

  viewPly = ply === total ? null : ply;
  selectedSquare = null;
  legalMoves = [];

  view = syncView();
  renderBoard(animation);
  renderStrips();
  renderStatus();
  renderOpening();
  renderMoves();
}

document.getElementById("rep-nav-first")?.addEventListener("click", () => {
  goToRepPlyAnimated(0);
});
document.getElementById("rep-nav-prev")?.addEventListener("click", () => {
  const history = repertoireGame.history();
  const current = repViewPly ?? history.length;
  if (current > 0) goToRepPlyAnimated(current - 1);
});
document.getElementById("rep-nav-next")?.addEventListener("click", () => {
  const history = repertoireGame.history();
  const current = repViewPly ?? history.length;
  if (editor || current < history.length) goToRepPlyAnimated(current + 1);
});
document.getElementById("rep-nav-last")?.addEventListener("click", () => {
  const history = repertoireGame.history();
  goToRepPlyAnimated(editor ? history.length + 200 : history.length);
});

function goToRepPlyAnimated(ply) {
  if (editor && !drill) {
    editorGoToPly(ply);
    return;
  }
  const history = repertoireGame.history();
  const total = history.length;

  if (ply < 0 || ply > total) return;
  const previousPly = repViewPly ?? total;
  if (ply === previousPly) return;

  const tempGame = new Chess();
  let lastPlayed = null;
  for (let i = 0; i < ply; i++) {
    lastPlayed = tempGame.move(history[i]);
  }

  let animation = false;
  if (ply === previousPly + 1 && lastPlayed) {
    animation = { from: lastPlayed.from, to: lastPlayed.to };
    playSoundForMove(lastPlayed);
  } else if (ply === previousPly - 1) {
    const undoneMove = new Chess();
    for (let i = 0; i < previousPly; i++) undoneMove.move(history[i]);
    const m = undoneMove.undo();
    if (m) {
      animation = { from: m.to, to: m.from };
      playSoundForMove(m);
    }
  }

  repViewPly = ply >= total ? null : ply;
  repSelectedSquare = null;
  repLegalMoves = [];

  renderRepertoireBoard(animation);
  renderRepertoireMoves();

  const displayGame = drill ? drillGame : syncRepView();
  if (repStatusEl) {
    repStatusEl.textContent =
      displayGame.turn() === "w" ? "White to move" : "Black to move";
  }
  renderRepertoireStrips(displayGame);
  renderRepertoireOpening(displayGame);
  requestEngineEvaluation(displayGame.fen(), "repertoire");
  renderRepertoire();
  renderRepLibrary();
}

window.addEventListener("keydown", (e) => {
  if (
    drag ||
    repDrag ||
    drill ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
  ) {
    return;
  }

  if (lesson && !trainMode) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      previousLessonMove();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      nextLessonMove();
    }
    return;
  }

  const isRepPage = !pages.repertoire.hidden;
  const isPlayPage = !pages.play.hidden;
  const isAnalysePage = !pages.analyse.hidden;

  if (!isRepPage && !isPlayPage && !isAnalysePage) return;

  let current, maxPly;
  if (isPlayPage) {
    const sanMoves = game.history();
    maxPly = sanMoves.length;
    current = viewPly ?? maxPly;
  } else if (isRepPage) {
    const history = repertoireGame.history();
    maxPly = editor ? history.length + 200 : history.length;
    current = repViewPly ?? history.length;
  } else if (isAnalysePage) {
    maxPly = analyseHistory.length;
    current = analyseCurrentPly;
  }

  let nextPly = current;
  if (e.key === "ArrowLeft") nextPly = current - 1;
  else if (e.key === "ArrowRight") nextPly = current + 1;
  else if (e.key === "Home") nextPly = 0;
  else if (e.key === "End") nextPly = maxPly;
  else return;

  if (nextPly < 0 || nextPly > maxPly) return;
  e.preventDefault();

  if (isPlayPage) goToPlyAnimated(nextPly);
  else if (isRepPage) goToRepPlyAnimated(nextPly);
  else if (isAnalysePage) goToAnalysePly(nextPly);
});

undoBtnEl?.addEventListener("click", () => {
  if (onlineOn()) return;
  if (botPageOpen) {
    botTakeback();
    return;
  }
  if (drill) return;
  game.undo();
  viewPly = null;
  clearSelection();
  update(false);
});

document.getElementById("btn-flip")?.addEventListener("click", () => {
  orientation = orientation === "w" ? "b" : "w";
  update();
});

document.getElementById("btn-reset")?.addEventListener("click", () => {
  if (onlineOn()) return;
  if (botPageOpen) {
    botNewGame();
    return;
  }
  if (drill) {
    startDrill();
    return;
  }
  game.reset();
  viewPly = null;
  clearSelection();
  update();
});

// ---------- Stockfish'e karşı oyna ----------
const BOT_GAME_KEY = "azurite-bot-game";
const BOT_PREFS_KEY = "azurite-bot-prefs";
const BOT_STATS_KEY = "azurite-bot-stats";

const botEl = (id) => document.getElementById(id);

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const BOT_OPTS_KEY = "azurite-bot-opts";
function botOpts() {
  return {
    eval: false,
    takeback: true,
    hint: false,
    ...readJson(BOT_OPTS_KEY, {}),
  };
}
function botApplyOptions() {
  const o = botOpts();
  document
    .querySelector("#play")
    ?.classList.toggle("bot-eval-off", botPageOpen && !o.eval);
  const checks = {
    "bot-opt-eval": o.eval,
    "bot-opt-takeback": o.takeback,
    "bot-opt-hint": o.hint,
  };
  for (const [id, v] of Object.entries(checks)) {
    const el = botEl(id);
    if (el) el.checked = v;
  }
  const hint = botEl("bot-hint");
  if (hint) hint.hidden = !o.hint;
  const tb = botEl("bot-takeback");
  if (tb) tb.hidden = !o.takeback;
}

function botColorName(c) {
  return c === "w" ? "White" : "Black";
}

// Yerleşik kitap + senin Openings kütüphanendeki (JSON) açılışlar
function botOpeningList() {
  const list = BOT_BOOK.map((o) => ({ ...o, variations: [...o.variations] }));
  const byName = new Map(list.map((o) => [o.name.toLowerCase(), o]));
  for (const o of openingLibrary) {
    const existing = byName.get(o.name.toLowerCase());
    if (existing) {
      // Aynı isimli açılış (örn. Scotch Game): Openings kütüphanesindeki varyantları da kitaba kat
      const have = new Set(
        existing.variations.map((v) => v.name.toLowerCase()),
      );
      for (const v of o.variations) {
        if (have.has(v.name.toLowerCase())) continue;
        have.add(v.name.toLowerCase());
        existing.variations.push({
          name: v.name,
          moves: v.moves.map((m) => m.san),
        });
      }
      continue;
    }
    list.push({
      id: o.id || o.name,
      name: o.name,
      color: o.color,
      note: "",
      variations: o.variations.map((v) => ({
        name: v.name,
        moves: v.moves.map((m) => m.san),
      })),
    });
  }
  return list;
}

function populateBotSetup() {
  const eloSel = botEl("bot-elo");
  const colorSel = botEl("bot-color");
  const openSel = botEl("bot-opening");
  const varSel = botEl("bot-variation");
  if (!eloSel || !openSel) return;
  const prefs = readJson(BOT_PREFS_KEY, {});

  if (!eloSel.options.length) {
    for (const lvl of BOT_LEVELS) {
      const o = document.createElement("option");
      o.value = String(lvl.elo);
      o.textContent = lvl.label;
      eloSel.appendChild(o);
    }
    eloSel.value = String(prefs.elo ?? 1500);
    if (!eloSel.value) eloSel.value = "1500";
    colorSel.value = prefs.color ?? "w";
  }

  // Stockfish'in oynayacağı taraf için açılışlar
  const humanChoice = colorSel.value;
  const keep = openSel.options.length ? openSel.value : prefs.opening;
  const list = botOpeningList();
  openSel.innerHTML = '<option value="any">Any</option>';
  const sides =
    humanChoice === "w"
      ? ["black"]
      : humanChoice === "b"
        ? ["white"]
        : ["white", "black"];
  for (const opening of list) {
    if (!sides.includes(opening.color)) continue;
    const o = document.createElement("option");
    o.value = opening.id;
    o.textContent =
      opening.name +
      (opening.note ? ` (${opening.note})` : "") +
      (humanChoice === "r" ? ` · SF plays ${opening.color}` : "");
    openSel.appendChild(o);
  }
  openSel.value = [...openSel.options].some((o) => o.value === keep)
    ? keep
    : "any";

  // Varyant seçici
  const chosen = list.find((o) => o.id === openSel.value);
  const keepVar = varSel.value;
  varSel.innerHTML = '<option value="random">Random</option>';
  if (chosen) {
    for (const v of chosen.variations) {
      const o = document.createElement("option");
      o.value = v.name;
      o.textContent = v.name;
      varSel.appendChild(o);
    }
  }
  varSel.value = [...varSel.options].some((o) => o.value === keepVar)
    ? keepVar
    : "random";
  botEl("bot-variation-wrap").hidden = !chosen;

  const hint = botEl("bot-opening-hint");
  if (hint) {
    hint.textContent = !chosen
      ? ""
      : chosen.note
        ? `Stockfish plays this as ${chosen.color} ${chosen.note}. It follows the line while your moves allow it, then plays on its own.`
        : "Stockfish follows this opening for as long as your moves allow it, then plays on its own.";
  }

  const st = readJson(BOT_STATS_KEY, { w: 0, d: 0, l: 0 });
  const rec = botEl("bot-record");
  if (rec)
    rec.textContent =
      st.w + st.d + st.l
        ? `Your record vs Stockfish: ${st.w}W · ${st.d}D · ${st.l}L`
        : "";
}

function botRenderPanel() {
  const panel = botEl("bot-panel");
  if (!panel) return;
  panel.hidden = !botPageOpen;
  botApplyOptions();
  if (!botPageOpen) return;
  botEl("bot-setup").hidden = !!bot;
  botEl("bot-game").hidden = !bot;
  if (!bot) {
    populateBotSetup();
    return;
  }
  botEl("bot-info").textContent =
    `You (${botColorName(bot.humanColor)}) vs Stockfish ${bot.elo >= 3190 ? "Max" : bot.elo}` +
    (bot.opening ? ` · ${bot.opening.name}` : "");
  const res = botEl("bot-result");
  if (!bot.over)
    res.textContent = bot.thinking
      ? "Stockfish is thinking…"
      : game.turn() === bot.humanColor
        ? "Your move"
        : "";
  botEl("bot-takeback").disabled =
    bot.over || bot.thinking || game.history().length === 0;
  botEl("bot-hint").disabled =
    bot.over || bot.thinking || game.turn() !== bot.humanColor;
  botEl("bot-analyse").disabled = game.history().length === 0;
  botEl("bot-resign").disabled = bot.over;
}

function enterBotPage() {
  if (botPageOpen) {
    botRenderPanel();
    return;
  }
  botPageOpen = true;
  botApplyOptions();
  if (lesson) exitLearn();
  if (drill) endDrill();
  botSavedPlay = { pgn: game.pgn(), orientation };
  const saved = readJson(BOT_GAME_KEY, null);
  if (saved && saved.pgn !== undefined) {
    startBotGame(saved, true);
  } else {
    game.reset();
    viewPly = null;
    clearSelection();
    update(false);
    botRenderPanel();
  }
}

function leaveBotPage() {
  botHideResult();
  botPageOpen = false;
  if (bot) bot.token++;
  botEngine.stop();
  bot = null;
  game.reset();
  if (botSavedPlay?.pgn) game.loadPgn(botSavedPlay.pgn);
  if (botSavedPlay) orientation = botSavedPlay.orientation;
  botSavedPlay = null;
  viewPly = null;
  clearSelection();
  const panel = botEl("bot-panel");
  if (panel) panel.hidden = true;
  botApplyOptions();
  drillHintSquares = [];
  update(false);
}

function startBotGame(opts, resume = false) {
  const opening = botOpeningList().find((o) => o.id === opts.openingId) || null;
  let humanColor = opts.humanColor;
  if (humanColor === "r") humanColor = Math.random() < 0.5 ? "w" : "b";
  const stockfishColor = humanColor === "w" ? "b" : "w";
  bot = {
    elo: Number(opts.elo) || 1500,
    humanColor,
    openingId: opts.openingId || "any",
    opening: opening && opening.color[0] === stockfishColor ? opening : null,
    variation: opts.variation || "random",
    token: (bot?.token ?? 0) + 1,
    thinking: false,
    over: false,
    counted: false,
    premoves: [],
  };
  botHideResult();
  game.reset();
  if (resume && opts.pgn) {
    try {
      game.loadPgn(opts.pgn);
    } catch {
      game.reset();
    }
  }
  orientation = humanColor;
  viewPly = null;
  clearSelection();
  botPersist();
  update(false);
  botRenderPanel();
  if (game.isGameOver()) botFinish();
  else botPlay();
}

function botPersist() {
  if (!bot || bot.over) {
    try {
      localStorage.removeItem(BOT_GAME_KEY);
    } catch {}
    return;
  }
  writeJson(BOT_GAME_KEY, {
    elo: bot.elo,
    humanColor: bot.humanColor,
    openingId: bot.openingId,
    variation: bot.variation,
    pgn: game.pgn(),
  });
}

// Stockfish'in seçili açılış varyantlarından birini sürdürmesi (oynanan hamleler uyuyorsa)
function botBookMove() {
  if (!bot?.opening) return null;
  const hist = game.history();
  const ply = hist.length;
  const matching = [];
  const norm = (s) => String(s).replace(/[+#]/g, "");
  for (const v of bot.opening.variations) {
    if (v.moves.length <= ply) continue;
    let ok = true;
    for (let i = 0; i < ply; i++) {
      if (norm(v.moves[i]) !== norm(hist[i])) {
        ok = false;
        break;
      }
    }
    if (ok) matching.push(v);
  }
  if (!matching.length) return null;
  // Seçilen varyant hâlâ uyuyorsa onu sürdür, uymuyorsa aynı açılışın diğer varyantlarına geç
  const preferred =
    bot.variation !== "random"
      ? matching.filter((v) => v.name === bot.variation)
      : [];
  const pool = preferred.length ? preferred : matching;
  const v = pool[Math.floor(Math.random() * pool.length)];
  // Yasal olduğunu doğrula (chess.js ile); olmazsa Stockfish düşünsün
  const probe = new Chess(game.fen());
  try {
    const m = probe.move(v.moves[ply]);
    return { from: m.from, to: m.to, promotion: m.promotion || "q" };
  } catch {
    return null;
  }
}

const PREMOVE_KEY = "azurite-premove";
function premoveOpts() {
  return { on: true, multi: false, ...readJson(PREMOVE_KEY, {}) };
}

// ---- Ortak premove yardımcıları (Stockfish, Train, drill, puzzle) ----
// Liste elemanı: { from, to, promotion }. "Çoklu" kapalıysa listede en fazla 1 hamle kalır; açıksa sınır yok.
function pmQueue(list, from, to, promotion) {
  if (!premoveOpts().multi) list.length = 0;
  list.push({ from, to, promotion });
}

// Premove hedefleri: taşın GEOMETRİSİNE göre tüm olası kareler (engeller, şah
// tehdidi ve rakip/kendi taş ayrımı yok). Sıra sana gelince hamle yasal
// değilse pmLegal ile iptal edilir. Vezir uzak bir kareye, rakip taşı yemek
// için bile premove yapabilir.
function pmMoves(g, from) {
  const piece = g.get(from);
  if (!piece) return [];
  const fx = FILES.indexOf(from[0]);
  const fy = Number(from[1]);
  const out = [];
  const push = (x, y) => {
    if (x < 0 || x > 7 || y < 1 || y > 8) return;
    const to = FILES[x] + y;
    if (to === from) return;
    const target = g.get(to);
    if (target && target.type === "k") return;
    const m = { color: piece.color, from, to, piece: piece.type };
    if (target) m.captured = target.type;
    if (piece.type === "p" && (y === 8 || y === 1)) m.promotion = "q";
    out.push(m);
  };
  const R = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const B = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  switch (piece.type) {
    case "n":
      for (const [dx, dy] of [
        [1, 2],
        [2, 1],
        [-1, 2],
        [-2, 1],
        [1, -2],
        [2, -1],
        [-1, -2],
        [-2, -1],
      ])
        push(fx + dx, fy + dy);
      break;
    case "k":
      for (const [dx, dy] of [...R, ...B]) push(fx + dx, fy + dy);
      if (from === (piece.color === "w" ? "e1" : "e8")) {
        push(fx + 2, fy);
        push(fx - 2, fy);
      }
      break;
    case "p": {
      const dir = piece.color === "w" ? 1 : -1;
      push(fx, fy + dir);
      if (fy === (piece.color === "w" ? 2 : 7)) push(fx, fy + 2 * dir);
      push(fx + 1, fy + dir);
      push(fx - 1, fy + dir);
      break;
    }
    default: {
      const dirs =
        piece.type === "r" ? R : piece.type === "b" ? B : [...R, ...B];
      for (const [dx, dy] of dirs)
        for (let k = 1; k < 8; k++) push(fx + dx * k, fy + dy * k);
    }
  }
  return out;
}

// Hedefte kendi taşımız varsa ya da hamle şu an yasal değilse terfi sorusu
// sorulmaz (vezir varsayılır); hamle premove olarak sıraya girer.
function pmIsConditionalTarget(g, to, color, from = null) {
  const target = g.get(to);
  if (target && target.color === color) return true;
  if (!from) return false;
  return !g.moves({ square: from, verbose: true }).some((m) => m.to === to);
}

function pmFlipFen(fen, color) {
  const p = fen.split(" ");
  p[1] = color;
  p[3] = "-";
  return p.join(" ");
}

// Sıra rakipteyken insanın hamlelerini üretmek için sırası çevrilmiş pozisyon.
// Sıradaki ön hamleler de uygulanır, böylece art arda ön hamle yapılabilir.
function pmSim(baseGame, color, list) {
  let g;
  try {
    g = new Chess(pmFlipFen(baseGame.fen(), color));
  } catch {
    return null;
  }
  for (const pm of list) {
    let m = null;
    try {
      m = g.move({ from: pm.from, to: pm.to, promotion: pm.promotion || "q" });
    } catch {}
    if (!m) break;
    try {
      g = new Chess(pmFlipFen(g.fen(), color));
    } catch {
      return g;
    }
  }
  return g;
}

// Gerçek pozisyonda (sıra insanda) bu ön hamle hâlâ yasal mı?
function pmLegal(g, pm) {
  return g
    .moves({ verbose: true })
    .some(
      (m) =>
        m.from === pm.from &&
        m.to === pm.to &&
        (!m.promotion || m.promotion === (pm.promotion || "q")),
    );
}

const pmHas = (list, name) =>
  !!list?.some((p) => p.from === name || p.to === name);

// Ana tahta (Play sayfası): Stockfish veya opening Train rakip sırasındayken
function playPremoveCtx() {
  if (!premoveOpts().on) return null;
  if (onlineOn()) return online.premoveCtx();
  if (botPageOpen) {
    if (bot && !bot.over && bot.thinking)
      return { list: bot.premoves, color: bot.humanColor };
    return null;
  }
  if (trainMode && lesson && trainPhase === "opponent") {
    lesson.premoves ||= [];
    return { list: lesson.premoves, color: lesson.opening.color[0] };
  }
  return null;
}

// Gösterim için ham liste (bekleyen ön hamleler)
function playPremoveRaw() {
  if (onlineOn()) return online.premoveRaw();
  if (botPageOpen) return bot?.premoves;
  if (trainMode) return lesson?.premoves;
  return null;
}

// Play tahtasında bekleyen ön hamleyi uygula
// Online play: run the queued premove once it is my turn
function onlineRunPremove(list) {
  if (!list?.length) return;
  const pm = list.shift();
  if (!premoveOpts().on || !online?.canMove() || !pmLegal(game, pm)) {
    list.length = 0;
    renderBoard();
    return;
  }
  setTimeout(() => {
    if (online?.canMove())
      playMove(pm.from, pm.to, pm.promotion || "q", false, true);
  }, 80);
}

function playRunPremove(list) {
  if (onlineOn()) return onlineRunPremove(list);
  if (!list?.length) return;
  const pm = list.shift();
  const cancelAll = () => {
    list.length = 0;
    renderBoard();
  };
  const human = botPageOpen ? bot?.humanColor : lesson?.opening?.color?.[0];
  if (
    !premoveOpts().on ||
    !human ||
    game.isGameOver() ||
    game.turn() !== human ||
    (botPageOpen && (!bot || bot.over)) ||
    (!botPageOpen && !(trainMode && trainPhase === "your-move")) ||
    !pmLegal(game, pm)
  ) {
    cancelAll(); // artık yasal değil: kalan ön hamleler de iptal
    return;
  }
  setTimeout(() => {
    const ok = botPageOpen
      ? bot && !bot.over && game.turn() === bot.humanColor
      : trainMode && trainPhase === "your-move" && game.turn() === human;
    if (ok) playMove(pm.from, pm.to, pm.promotion || "q", false, true);
  }, 80);
}

// Repertoire drill tahtası: rakip hamlesi beklenirken
function repPremoveCtx() {
  if (!premoveOpts().on || !drill || drill.phase !== "opponent") return null;
  drill.premoves ||= [];
  return { list: drill.premoves, color: drill.rep.color };
}

function drillRunPremove() {
  const list = drill?.premoves;
  if (!list?.length) return;
  const pm = list.shift();
  if (
    !premoveOpts().on ||
    drill.phase !== "your-move" ||
    drillGame.turn() !== drill.rep.color ||
    !pmLegal(drillGame, pm)
  ) {
    list.length = 0;
    updateRepertoireBoard(false);
    return;
  }
  setTimeout(() => {
    if (!drill || drill.phase !== "your-move") return;
    repTryMove(pm.from, pm.to);
  }, 80);
}

// Puzzle tahtası: rakibin cevabı beklenirken
function puzzlePremoveCtx() {
  if (!premoveOpts().on || !currentPuzzle || puzzleFinished) return null;
  if (puzzleOppWaitId !== puzzleLoadId) return null;
  if (puzzlePremQ.id !== puzzleLoadId)
    puzzlePremQ = { id: puzzleLoadId, list: [] };
  return { list: puzzlePremQ.list, color: puzzlePlayerColor };
}

function puzzleRunPremove() {
  const q = puzzlePremQ;
  if (q.id !== puzzleLoadId || !q.list.length) return;
  const pm = q.list.shift();
  if (
    !premoveOpts().on ||
    puzzleFinished ||
    puzzleGame.turn() !== puzzlePlayerColor ||
    !pmLegal(puzzleGame, pm)
  ) {
    q.list.length = 0;
    renderPuzzleBoard(false);
    return;
  }
  const id = puzzleLoadId;
  setTimeout(() => {
    if (id !== puzzleLoadId || puzzleFinished) return;
    puzzleUserMove(pm.from, pm.to, true, pm.promotion);
  }, 80);
}

// Ayar değişince veya kapanınca bekleyen listeleri düzenle
function pmEnforce() {
  const o = premoveOpts();
  const lists = [
    bot?.premoves,
    lesson?.premoves,
    drill?.premoves,
    puzzlePremQ.list,
  ];
  for (const l of lists) {
    if (!l) continue;
    if (!o.on) l.length = 0;
    else if (!o.multi && l.length > 1) l.splice(0, l.length - 1);
  }
  renderBoard();
  updateRepertoireBoard(false);
  renderPuzzleBoard(false);
}

const botDelay = (ms) => new Promise((r) => setTimeout(r, ms));

async function botPlay() {
  if (!bot || bot.over || bot.thinking || game.isGameOver()) return;
  if (game.turn() === bot.humanColor) return;
  bot.thinking = true;
  const token = bot.token;
  botRenderPanel();

  let move = botBookMove();
  try {
    if (move) {
      await botDelay(300 + Math.random() * 500);
    } else {
      const legal = game
        .moves({ verbose: true })
        .map((m) => m.from + m.to + (m.promotion ?? ""));
      const fen = game.fen();
      const [uci] = await Promise.all([
        botEngine.pickMove(fen, legal, bot?.elo ?? 1500),
        botDelay(250),
      ]);
      if (uci)
        move = {
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4] || "q",
        };
    }
  } catch (error) {
    console.error("Stockfish bot failed:", error);
    const fallback = game.moves({ verbose: true });
    const pick = fallback[Math.floor(Math.random() * fallback.length)];
    if (pick)
      move = { from: pick.from, to: pick.to, promotion: pick.promotion || "q" };
  }
  if (!bot || token !== bot.token || bot.over) return;
  bot.thinking = false;
  if (!move) {
    botRenderPanel();
    return;
  }
  playMove(move.from, move.to, move.promotion, true, true);
  playRunPremove(bot?.premoves);
}

function botAfterMove() {
  if (!bot) return;
  botPersist();
  if (game.isGameOver()) {
    botFinish();
    return;
  }
  botRenderPanel();
  botPlay();
}

function botFinish(resigned = false) {
  if (!bot || bot.over) return;
  bot.over = true;
  bot.thinking = false;
  let text;
  let outcome; // w | d | l  (insan açısından)
  if (resigned) {
    text = "You resigned. Stockfish wins.";
    outcome = "l";
  } else if (game.isCheckmate()) {
    const loser = game.turn();
    outcome = loser === bot.humanColor ? "l" : "w";
    text =
      outcome === "w" ? "Checkmate — you win!" : "Checkmate — Stockfish wins.";
  } else {
    outcome = "d";
    text = game.isStalemate()
      ? "Draw by stalemate."
      : game.isThreefoldRepetition()
        ? "Draw by repetition."
        : game.isInsufficientMaterial()
          ? "Draw — insufficient material."
          : "Draw.";
  }
  if (!bot.counted) {
    bot.counted = true;
    const st = readJson(BOT_STATS_KEY, { w: 0, d: 0, l: 0 });
    st[outcome] = (st[outcome] || 0) + 1;
    writeJson(BOT_STATS_KEY, st);
    track("bot", {
      outcome,
      elo: bot.elo,
      mate: outcome === "w" && game.isCheckmate(),
      color: bot.humanColor,
      plies: game.history().length,
    });
  }
  botPersist();
  botRenderPanel();
  botEl("bot-result").textContent = text;
  botEl("bot-takeback").disabled = true;
  botEl("bot-resign").disabled = true;
  statusEl.textContent = text;
  botShowResult(outcome, resigned, text);
}

// Oyun bittiğinde tahtanın üstünde sonuç kartı + mat olan şahın yanıp sönmesi
function botShowResult(outcome, resigned, reasonText) {
  const overlay = botEl("bot-result-overlay");
  if (!overlay) return;

  if (game.isCheckmate()) {
    const loser = game.turn();
    const board = game.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p && p.type === "k" && p.color === loser) {
          const name = "abcdefgh"[f] + (8 - r);
          boardEl
            .querySelector(`[data-square="${name}"]`)
            ?.classList.add("mate-pulse");
        }
      }
    }
  }

  const title =
    outcome === "w"
      ? "You win!"
      : outcome === "l"
        ? resigned
          ? "You resigned"
          : "Stockfish wins"
        : "Draw";
  const sub = reasonText.replace(
    /^(Checkmate — you win!|Checkmate — Stockfish wins\.|You resigned\. Stockfish wins\.)$/,
    (m) => (m.startsWith("Checkmate") ? "Checkmate" : "Better luck next time"),
  );
  botEl("bot-result-title").textContent = title;
  botEl("bot-result-text").textContent = sub;
  const card = botEl("bot-result-card");
  card.className = `drill-complete-card bot-result-card ${outcome === "w" ? "win" : outcome === "l" ? "loss" : "draw"}`;

  const icon = botEl("bot-result-icon");
  icon.innerHTML = "";
  const kings =
    outcome === "d"
      ? ["w", "b"]
      : [outcome === "w" ? bot.humanColor : bot.humanColor === "w" ? "b" : "w"];
  for (const color of kings) icon.appendChild(createPieceEl(color, "k"));

  clearTimeout(botResultTimer);
  botResultTimer = setTimeout(() => {
    if (bot?.over && botPageOpen) overlay.hidden = false;
  }, 900);
}

let botResultTimer = null;
function botHideResult() {
  clearTimeout(botResultTimer);
  const overlay = botEl("bot-result-overlay");
  if (overlay) overlay.hidden = true;
}

function botTakeback() {
  if (!bot || bot.over || bot.thinking || !botOpts().takeback) return;
  const hist = game.history();
  if (!hist.length) return;
  game.undo();
  // İnsan sırasına gelene kadar geri al
  if (game.turn() !== bot.humanColor && game.history().length) game.undo();
  viewPly = null;
  clearSelection();
  botPersist();
  update(false);
  botRenderPanel();
  botPlay();
}

async function botHint() {
  if (!bot || bot.over || bot.thinking || game.turn() !== bot.humanColor)
    return;
  const legal = game
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ""));
  const btn = botEl("bot-hint");
  btn.disabled = true;
  try {
    const uci = await botEngine.pickMove(game.fen(), legal, 3190);
    if (uci && bot && !bot.over && game.turn() === bot.humanColor) {
      drillHintSquares = [uci.slice(0, 2), uci.slice(2, 4)];
      renderBoard();
    }
  } catch (error) {
    console.error("Hint failed:", error);
  }
  botRenderPanel();
}

function botAnalyse() {
  if (!bot || !game.history().length) return;
  const copy = new Chess();
  try {
    copy.loadPgn(game.pgn());
  } catch {
    return;
  }
  const you = "You";
  const sf = `Stockfish ${bot.elo >= 3190 ? "Max" : bot.elo}`;
  const white = bot.humanColor === "w" ? you : sf;
  const black = bot.humanColor === "w" ? sf : you;
  copy.setHeader("Event", "Chexel vs Stockfish");
  copy.setHeader("White", white);
  copy.setHeader("Black", black);
  const pgn = copy.pgn();
  const orient = bot.humanColor;
  showPage("analyse");
  history.replaceState(null, "", "#analyse");
  loadAnalyseGame(pgn, orient, white, black, you);
}

function botNewGame() {
  botHideResult();
  if (bot) bot.token++;
  botEngine.stop();
  bot = null;
  try {
    localStorage.removeItem(BOT_GAME_KEY);
  } catch {}
  game.reset();
  viewPly = null;
  clearSelection();
  update(false);
  botRenderPanel();
}

botEl("bot-start")?.addEventListener("click", () => {
  const opts = {
    elo: botEl("bot-elo").value,
    humanColor: botEl("bot-color").value,
    openingId: botEl("bot-opening").value,
    variation: botEl("bot-variation").value,
  };
  writeJson(BOT_PREFS_KEY, {
    elo: opts.elo,
    color: opts.humanColor,
    opening: opts.openingId,
  });
  startBotGame(opts);
});
botEl("bot-color")?.addEventListener("change", populateBotSetup);
botEl("bot-opening")?.addEventListener("change", () => {
  botEl("bot-variation").value = "random";
  populateBotSetup();
});
botEl("bot-takeback")?.addEventListener("click", botTakeback);
botEl("bot-resign")?.addEventListener("click", () => botFinish(true));
botEl("bot-new")?.addEventListener("click", botNewGame);
botEl("bot-hint")?.addEventListener("click", botHint);
botEl("bot-result-close")?.addEventListener("click", botHideResult);
botEl("bot-result-new")?.addEventListener("click", botNewGame);
botEl("bot-result-analyse")?.addEventListener("click", () => {
  botHideResult();
  botAnalyse();
});
botEl("bot-analyse")?.addEventListener("click", botAnalyse);
for (const key of ["eval", "takeback", "hint"]) {
  botEl(`bot-opt-${key}`)?.addEventListener("change", (e) => {
    writeJson(BOT_OPTS_KEY, { ...botOpts(), [key]: e.target.checked });
    botApplyOptions();
    drillHintSquares = [];
    update(false);
    botRenderPanel();
  });
}

let openingBook = null;
let curatedOpening = null;
let openingLibrary = curatedOpening ? [curatedOpening] : [];
let lesson = null;
let savedPlayState = null;

// All lines of an opening (from the library), each with its saved progress or an empty stub.
function openingRoadVars(opening) {
  const variations = Object.values(opening.variations || {});
  const lib = openingLibrary.find(
    (o) => o.id === opening.id || o.name === opening.name,
  );
  if (!lib?.variations?.length) return variations;
  return lib.variations.map(
    (lv) =>
      opening.variations?.[lv.id || lv.name] ||
      variations.find((v) => v.id === lv.id || v.name === lv.name) || {
        id: lv.id,
        name: lv.name,
        progress: 0,
      },
  );
}

function renderProfileProgress() {
  renderPuzzleProfile();

  const container = document.getElementById("profile-opening-progress");
  if (!container) return;

  const openings = Object.values(openingProgress).filter(
    (opening) => opening.studied,
  );
  const mastered = openings.reduce((total, opening) => {
    return (
      total +
      Object.values(opening.variations).filter(
        (variation) => (variation.progress || 0) >= 90,
      ).length
    );
  }, 0);

  const perfectTrainings = openings.reduce((total, opening) => {
    return (
      total +
      Object.values(opening.variations).reduce((sum, variation) => {
        return sum + (variation.trainCount || 0);
      }, 0)
    );
  }, 0);

  document.getElementById("profile-openings-count").textContent =
    openings.length;
  document.getElementById("profile-mastered-count").textContent = mastered;
  document.getElementById("profile-perfect-count").textContent =
    perfectTrainings;

  container.innerHTML = "";

  if (!openings.length) {
    container.innerHTML = emptyState({
      img: "wK",
      title: "No opening progress yet",
      text: "Learn your first opening line and your progress, mastery and weak spots will show up here.",
      go: "openings",
      label: "Pick an opening",
    });
    return;
  }

  openings.forEach((opening) => {
    const variations = Object.values(opening.variations);
    // Every line of the opening counts, including the ones not started yet (0%).
    const roadVars = openingRoadVars(opening);
    const openingPercent = roadVars.length
      ? Math.round(
          roadVars.reduce(
            (sum, variation) => sum + getVariationProgress(variation),
            0,
          ) / roadVars.length,
        )
      : 0;

    const card = document.createElement("article");
    card.className = "profile-opening-card";

    const header = document.createElement("div");
    header.className = "profile-opening-header";

    const title = document.createElement("h3");
    title.textContent = opening.name;

    const percent = document.createElement("strong");
    percent.textContent = `${openingPercent}%`;

    header.append(title, percent);

    const track = document.createElement("div");
    track.className = "profile-progress-track";

    const fill = document.createElement("div");
    fill.className = "profile-progress-fill";
    fill.style.width = `${openingPercent}%`;

    track.appendChild(fill);
    card.append(header, track);
    if (roadVars.length > 1)
      card.appendChild(
        buildRoadmap(roadVars, getVariationProgress, (i, v) =>
          learnFromRoadmap(opening, v),
        ),
      );

    variations.forEach((variation) => {
      const row = document.createElement("div");
      row.className = "profile-variation-row";

      const rowHeader = document.createElement("div");
      rowHeader.className = "profile-variation-header";

      const name = document.createElement("span");
      name.textContent = variation.name;

      const value = document.createElement("strong");
      value.textContent = `${getVariationProgress(variation)}%`;

      name.appendChild(masteryDots(getVariationProgress(variation)));
      rowHeader.append(name, value);

      const rowTrack = document.createElement("div");
      rowTrack.className = "profile-progress-track";

      const rowFill = document.createElement("div");
      rowFill.className = "profile-progress-fill";
      rowFill.style.width = `${getVariationProgress(variation)}%`;

      rowTrack.appendChild(rowFill);
      row.append(rowHeader, rowTrack);

      const avg = averageAccuracy(variation);
      if (variation.trainCount) {
        const meta = document.createElement("div");
        meta.className = "profile-variation-meta";
        meta.textContent = `${variation.trainCount} train run${variation.trainCount === 1 ? "" : "s"}${avg !== null ? ` · avg accuracy ${avg}%` : ""}`;
        row.appendChild(meta);
      }
      const spots = troubleSpots(variation);
      if (spots.length) {
        const t = document.createElement("div");
        t.className = "profile-trouble";
        t.append("Trouble spots:");
        for (const sp of spots) {
          const chip = document.createElement("span");
          chip.className = "chip";
          chip.textContent = `${sp.label} ×${sp.bad}`;
          t.appendChild(chip);
        }
        row.appendChild(t);
      }
      card.appendChild(row);
    });

    container.appendChild(card);
  });
}

// Roadmap node click: open that variation's Learn view
function learnFromRoadmap(progressOpening, progressVariation) {
  const lib = openingLibrary.find(
    (o) => o.name === progressOpening.name || o.id === progressOpening.id,
  );
  const variation = lib?.variations.find(
    (v) => v.name === progressVariation.name || v.id === progressVariation.id,
  );
  if (!lib || !variation) return;
  if (drill) endDrill();
  if (lesson) exitLearn();
  startLearn(lib, false);
  const select = document.getElementById("learn-variation-select");
  if (select) select.value = variation.id;
  selectLearnVariation();
  recordLearn(lib, variation);
}

// Review: open one variation as Train / Learn / weak-move drill (used by study-review.js)
function reviewOpen(item, mode) {
  const lib = openingLibrary.find(
    (o) => o.id === item.oid || o.name === item.openingName,
  );
  const variation = lib?.variations.find(
    (v) => v.id === item.vid || v.name === item.variationName,
  );
  if (!lib || !variation) return false;
  if (mode === "learn") {
    learnFromRoadmap(
      { id: item.oid, name: item.openingName },
      { id: item.vid, name: item.variationName },
    );
    return true;
  }
  startTrain(lib);
  const select = document.getElementById("learn-variation-select");
  if (select) select.value = variation.id;
  selectLearnVariation();
  if (mode === "drill") {
    const plies = (item.weak || [])
      .map((p) => p.ply)
      .filter((p) => variation.moves[p]);
    if (plies.length) {
      lesson.reviewDrill = true;
      lesson.trainSessionRecorded = true; // a drill is not a full run: no accuracy entry, no XP
      lesson.trainXpAwarded = true;
      lesson.fixing = true;
      lesson.mistakes = new Set(plies);
      lesson.fixQueue = [...plies].sort((a, b) => a - b);
      lesson.fixTotal = plies.length;
      startTrainFix(lesson.fixQueue.shift());
    }
  }
  return true;
}

function startTrain(opening) {
  if (drill) endDrill();
  if (lesson) exitLearn();

  startLearn(opening, false);

  trainMode = true;
  trainHintShown = false;
  trainHintSquares = [];
  trainPhase = "your-move";
  trainMistakeCount = 0;
  trainCorrectMoves = 0;
  trainTotalMistakes = 0;

  lesson.mode = "train";
  beginTrainRun(-1);
}

const TRAIN_PART_PLIES = 12; // 6 tam hamle

function trainParts(len) {
  const parts = [];
  for (let from = 0; from < len; from += TRAIN_PART_PLIES) {
    let to = Math.min(len, from + TRAIN_PART_PLIES);
    if (len - to < 6) to = len; // çok kısa artık kalmasın
    parts.push([from, to]);
    if (to === len) break;
  }
  return parts;
}

// Which part a learn position belongs to (a finished part still counts as that part)
function learnPartOf(index, parts) {
  let k = 0;
  parts.forEach(([from], i) => {
    if (index > from) k = i;
  });
  return k;
}

const movesLabel = (from, to) =>
  `move${Math.ceil(to / 2) - Math.floor(from / 2) > 1 ? "s" : ""} ${Math.floor(from / 2) + 1}–${Math.ceil(to / 2)}`;

// Fill the line-complete popup for a finished part (not the whole line)
function setPartOverlay(mode, k) {
  const parts = trainParts(lesson.variation.moves.length);
  const [from, to] = parts[k];
  lesson.overlayMode = mode;
  lesson.overlayPart = k;
  const title = document.getElementById("learn-complete-title");
  const msg = document.getElementById("learn-complete-message");
  if (mode === "learn-part") {
    if (title) title.textContent = `Part ${k + 1} of ${parts.length} learned!`;
    if (msg)
      msg.innerHTML = `You've learned <span class="completed-variation">${movesLabel(from, to)}</span>. Lock it in now, it sticks much better.`;
  } else {
    if (title)
      title.textContent = `Part ${k + 1} of ${parts.length} locked in!`;
    if (msg)
      msg.innerHTML = `<span class="completed-variation">${movesLabel(0, to)}</span> are in your memory. Ready for the next part?`;
  }
}

// Show the "part learned" popup and lock the lesson at the part boundary
function openLearnPartOverlay(k, quiet = false) {
  const parts = trainParts(lesson.variation.moves.length);
  lesson.partShown ||= new Set();
  lesson.partShown.add(k);
  lesson.partGate = parts[k][1];
  learnHintMove = null;
  setPartOverlay("learn-part", k);
  const ov = document.getElementById("learn-complete-overlay");
  if (!quiet) playSound("promote", 0.5);
  // already open (or opening): leave it alone, no flicker, no repeated sound
  if (!ov.hidden || lesson.partOverlayPending) return;
  ov.hidden = true;
  clearTimeout(learnCompleteTimer);
  lesson.partOverlayPending = true;
  learnCompleteTimer = setTimeout(() => {
    if (lesson) lesson.partOverlayPending = false;
    if (lesson && !trainMode && lesson.index === parts[k][1]) {
      if (learnCompleteStats) learnCompleteStats.innerHTML = "";
      updateLineCompleteButtons();
      ov.hidden = false;
    }
  }, 400);
  update(false);
}

// Back to guided learning at a given ply (after a part was trained)
function resumeLearnAt(idx) {
  leaveTrainState();
  lesson.mode = "learn";
  lesson.trainCumulative = false;
  lesson.partGate = null;
  lesson.partIdx = -1;
  lesson.trainTo = null;
  lesson.fixing = false;
  lesson.fixQueue = [];
  const moves = lesson.variation.moves;
  game.reset();
  viewPly = null;
  clearSelection();
  for (let i = 0; i < idx; i++)
    game.move({ from: moves[i].from, to: moves[i].to, promotion: "q" });
  lesson.index = idx;
  const nm = moves[idx];
  learnHintMove = nm ? { from: nm.from, to: nm.to } : null;
  update();
}

function trainEnd() {
  return lesson?.trainTo ?? lesson?.variation?.moves.length ?? 0;
}

function populatePartSelect() {
  const select = document.getElementById("train-part-select");
  if (!select || !lesson?.variation) return;
  const parts = trainParts(lesson.variation.moves.length);
  select.innerHTML = "";
  const full = document.createElement("option");
  full.value = "-1";
  full.textContent = "Full line";
  select.appendChild(full);
  if (parts.length > 1) {
    parts.forEach(([from, to], i) => {
      const o = document.createElement("option");
      o.value = String(i);
      o.textContent = `Part ${i + 1} · moves ${Math.floor(from / 2) + 1}–${Math.ceil(to / 2)}`;
      select.appendChild(o);
    });
  }
  select.value = String(lesson.partIdx ?? -1);
  if (select.value !== String(lesson.partIdx ?? -1)) select.value = "-1";
}

function beginTrainRun(partIdx = lesson?.partIdx ?? -1, cumulative = false) {
  if (!lesson || !lesson.variation) return;

  clearTimeout(learnCompleteTimer);
  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);
  clearTimeout(trainCorrectTimer);

  const moves = lesson.variation.moves;
  const parts = trainParts(moves.length);
  if (partIdx >= parts.length) partIdx = parts.length - 1;
  if (parts.length <= 1) partIdx = -1;
  let from = 0;
  let to = moves.length;
  if (partIdx >= 0) [from, to] = parts[partIdx];
  const cumul = cumulative && partIdx >= 0;
  if (cumul) from = 0; // play everything learned so far, from the start

  game.reset();
  viewPly = null;
  clearSelection();
  // Seçilen bölümden önceki hamleler hazır oynanır
  for (let i = 0; i < from; i++) {
    game.move({ from: moves[i].from, to: moves[i].to, promotion: "q" });
  }

  lesson.partIdx = partIdx;
  lesson.trainCumulative = cumul;
  lesson.partGate = null;
  lesson.trainCumulativePart = cumul ? partIdx : -1;
  lesson.overlayMode = "line";
  lesson.index = from;
  lesson.trainTo = to;
  lesson.mistakes = new Set();
  lesson.fixing = false;
  lesson.fixQueue = [];
  lesson.trainSessionRecorded = false;
  lesson.sessionRecorded = false;

  trainMode = true;
  trainHintShown = false;
  trainHintSquares = [];
  trainPhase = "your-move";
  trainMistakeCount = 0;
  learnHintMove = null;
  trainCorrectMoves = 0;
  trainTotalMistakes = 0;

  document.getElementById("learn-complete-overlay").hidden = true;
  hideTrainFixIntro();
  document.getElementById("train-hint").hidden = false;
  populatePartSelect();
  if (cumul) {
    const sel = document.getElementById("train-part-select");
    const opt = sel?.options[sel.selectedIndex];
    if (opt) opt.textContent = `Parts 1–${partIdx + 1} · ${movesLabel(0, to)}`;
  }

  showPage("play");
  update(false);
  continueTrain();
}

function startCurrentLearnTrain() {
  beginTrainRun(lesson?.partIdx ?? -1);
}

function hideTrainFixIntro() {
  const el = document.getElementById("train-fix-overlay");
  if (el) el.hidden = true;
}

function showTrainFixIntro() {
  const n = lesson.fixTotal || lesson.mistakes?.size || 0;
  trainPhase = "fix-intro";
  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);
  clearTimeout(learnCompleteTimer);
  document.getElementById("learn-complete-overlay").hidden = true;
  const msg = document.getElementById("train-fix-message");
  if (msg)
    msg.innerHTML = `You finished the line, but made a mistake in <b class="mistake-count-b">${n}</b> position${n === 1 ? "" : "s"}.`;
  playSound("promote", 0.5);
  const el = document.getElementById("train-fix-overlay");
  if (el) el.hidden = false;
  renderLearnPanel();
}

document.getElementById("train-fix-start")?.addEventListener("click", () => {
  hideTrainFixIntro();
  if (!trainMode || !lesson || trainPhase !== "fix-intro") return;
  if (lesson.fixQueue?.length) startTrainFix(lesson.fixQueue.shift());
});

function startTrainFix(ply) {
  const m = lesson.variation.moves[ply];
  if (!m) return;
  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);
  game.load(m.fenBefore);
  viewPly = null;
  lesson.index = ply;
  lesson.trainTo = ply + 1;
  trainPhase = "your-move";
  trainMistakeCount = 0;
  trainHintShown = false;
  trainHintSquares = [];
  learnHintMove = null;
  clearSelection();
  document.getElementById("learn-complete-overlay").hidden = true;
  hideTrainFixIntro();
  update(false);
  renderLearnPanel();
}

function startLearn(opening, recordStudy = true) {
  if (drill) endDrill();

  savedPlayState = {
    pgn: game.pgn(),
    orientation,
  };

  curatedOpening = opening;
  game.reset();
  viewPly = null;
  clearSelection();

  lesson = {
    opening,
    variation: null,
    index: 0,
    mistakes: new Set(),
    partIdx: -1,
    trainTo: null,
  };

  orientation = opening.color === "black" ? "b" : "w";
  const select = document.getElementById("learn-variation-select");
  select.innerHTML = "";

  opening.variations.forEach((variation) => {
    const option = document.createElement("option");
    option.value = variation.id;
    option.textContent = variation.name;
    select.appendChild(option);
  });

  const firstVariation = opening.variations[0];
  if (firstVariation) {
    select.value = firstVariation.id;
    lesson.variation = firstVariation;
    lesson.index = 0;
  }

  if (recordStudy && firstVariation) {
    recordLearn(opening, firstVariation);
  }

  showPage("play");
  update();
}

function selectLearnVariation() {
  if (!lesson) return;

  const select = document.getElementById("learn-variation-select");
  const variationId = select.value;
  const variation = lesson.opening.variations.find(
    (item) => item.id === variationId,
  );

  if (!variation) return;

  game.reset();
  viewPly = null;
  clearSelection();

  lesson.variation = variation;
  lesson.index = 0;
  lesson.partIdx = -1;
  lesson.trainTo = null;
  lesson.partShown = new Set();
  lesson.partGate = null;
  lesson.trainCumulative = false;
  lesson.overlayMode = "line";
  if (trainMode) {
    beginTrainRun(-1);
    return;
  }

  trainHintShown = false;
  trainHintSquares = [];
  trainPhase = "your-move";

  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);

  learnHintMove = null;
  document.getElementById("learn-complete-overlay").hidden = true;
  hideTrainFixIntro();
  update();
}

function nextLessonMove() {
  if (!lesson || !lesson.variation) return;

  if (viewPly !== null) {
    viewPly = null;
    update(false);
  }

  const moves = lesson.variation.moves;
  if (lesson.index >= moves.length) return;

  const moveData = moves[lesson.index];
  playMove(moveData.from, moveData.to, "q", false);
}

function previousLessonMove() {
  if (!lesson || !lesson.variation || lesson.index === 0) return;

  if (viewPly !== null) viewPly = null;

  game.undo();
  lesson.index--;

  if (lesson.overlayMode === "learn-part") {
    document.getElementById("learn-complete-overlay").hidden = true;
    clearTimeout(learnCompleteTimer);
    lesson.partOverlayPending = false;
  }
  clearSelection();
  update(false);
}

function exitLearn() {
  if (!lesson) return;

  trainMode = false;
  trainHintShown = false;
  trainHintSquares = [];
  trainPhase = "your-move";

  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);

  document.getElementById("train-hint").hidden = true;
  document.getElementById("learn-progress").hidden = false;
  document.getElementById("learn-explanation").hidden = false;
  document.getElementById("learn-back").hidden = false;
  document.getElementById("learn-next").hidden = false;

  game.reset();
  if (savedPlayState?.pgn) game.loadPgn(savedPlayState.pgn);
  if (savedPlayState) orientation = savedPlayState.orientation;

  lesson = null;
  savedPlayState = null;
  viewPly = null;
  clearSelection();
  update();
}

// On phones the Learn/Train panel is fixed to the bottom of the screen and the
// board size is computed from its height (see --learn-panel-h in style.css).
// Measure the real height instead of guessing it, so the moves strip and the
// board navigation always fit above the panel.
let learnPanelObserver = null;
function watchLearnPanelHeight() {
  if (learnPanelObserver) return;
  const panel = document.getElementById("learn-panel");
  if (!panel || typeof ResizeObserver === "undefined") return;
  const sync = () => {
    const h = Math.ceil(panel.getBoundingClientRect().height);
    if (h > 0) {
      document.documentElement.style.setProperty("--learn-panel-h", `${h}px`);
    }
  };
  learnPanelObserver = new ResizeObserver(sync);
  learnPanelObserver.observe(panel);
  sync();
}

function renderLearnPanel() {
  const panel = document.getElementById("learn-panel");
  if (!panel) return;

  panel.hidden = !lesson;
  if (!lesson) return;

  const isTrain = trainMode;

  document.getElementById("learn-progress").hidden = isTrain && !lesson.fixing;
  document.getElementById("learn-explanation").hidden =
    isTrain && !lesson.fixing;
  const partSelect = document.getElementById("train-part-select");
  if (partSelect) partSelect.hidden = !isTrain || partSelect.options.length < 2;
  document.getElementById("learn-back").hidden = isTrain;
  document.getElementById("learn-next").hidden = isTrain;
  document.getElementById("learn-exit").hidden = false;

  const hintButton = document.getElementById("train-hint");
  hintButton.hidden = !isTrain;
  hintButton.disabled = !isTrain || trainPhase !== "your-move";
  hintButton.textContent = "Hint";
  hintButton.classList.toggle("active", trainHintShown);

  document.getElementById("learn-title").textContent =
    `${lesson.opening.name} · ${lesson.variation?.name || ""} · ${isTrain ? "Train" : "Learn"}`;

  if (!lesson.variation) {
    document.getElementById("learn-progress").textContent =
      "Choose a variation to begin.";
    document.getElementById("learn-explanation").textContent =
      "Starting position. Press Next to begin.";
    document.getElementById("learn-back").disabled = true;
    document.getElementById("learn-next").disabled = true;
    return;
  }

  const moves = lesson.variation.moves;
  const currentMove = moves[lesson.index - 1];

  const fixing = isTrain && lesson.fixing;
  const fixTotal = lesson.fixTotal || 0;
  const fixLeft = lesson.fixQueue?.length ?? 0;
  // Sıradaki hata kuyruktan çıkarıldığı için mevcut sıra = toplam - kalan
  const fixNo = fixTotal - fixLeft;
  document.getElementById("learn-progress").textContent = fixing
    ? `Mistake review · ${Math.min(Math.max(fixNo, 1), fixTotal)} / ${fixTotal}`
    : (() => {
        const ps = trainParts(moves.length);
        const k = learnPartOf(lesson.index, ps);
        return ps.length > 1
          ? `Part ${k + 1} / ${ps.length} · Move ${lesson.index} / ${moves.length}`
          : `Move ${lesson.index} / ${moves.length}`;
      })();
  {
    const ps = trainParts(moves.length);
    const prog = document.getElementById("learn-progress");
    let bar = document.getElementById("learn-parts-bar");
    if (!bar && prog) {
      bar = document.createElement("div");
      bar.id = "learn-parts-bar";
      prog.insertAdjacentElement("afterend", bar);
    }
    if (bar) {
      bar.hidden = isTrain || ps.length < 2;
      watchLearnPanelHeight();
      if (!bar.hidden) {
        const cur = learnPartOf(lesson.index, ps);
        bar.innerHTML = ps
          .map(([f, t], i) => {
            const pct = Math.max(0, Math.min(1, (lesson.index - f) / (t - f)));
            return `<span class="lp${pct >= 1 ? " done" : ""}${i === cur ? " cur" : ""}" title="Part ${i + 1}: ${movesLabel(f, t)}"><i style="width:${pct * 100}%"></i></span>`;
          })
          .join("");
      }
    }
  }
  if (fixing) {
    const side = game.turn() === "w" ? "White" : "Black";
    let text;
    if (trainPhase === "fix-intro") {
      text = "Press “Start review” to begin fixing your mistakes.";
    } else if (trainPhase === "fix-wait") {
      text = fixLeft
        ? "✔ Correct! Next mistake coming up…"
        : "✔ Correct! That was the last one.";
    } else {
      text =
        `You played a wrong move in this position earlier. ` +
        `Find the correct move for ${side}.` +
        (trainMistakeCount >= 1
          ? " The highlighted square shows where to look."
          : " Press Hint if you need help.");
    }
    const expl = document.getElementById("learn-explanation");
    expl.textContent = text;
    if (trainPhase === "fix-intro") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "inline-start";
      b.textContent = "Start review";
      b.addEventListener("click", () =>
        document.getElementById("train-fix-start")?.click(),
      );
      expl.append(" ", b);
    }
  } else {
    document.getElementById("learn-explanation").textContent =
      currentMove?.explanation || "Starting position. Press Next to begin.";
  }
  document.getElementById("learn-back").disabled = lesson.index === 0;
  document.getElementById("learn-next").disabled = lesson.index >= moves.length;
}

function renderOpenings() {
  const list = document.querySelector("#openings-list");
  if (!list) return;
  list.innerHTML = "";

  const query = (document.getElementById("opening-search")?.value || "")
    .trim()
    .toLowerCase();
  const colorFilter =
    document.getElementById("opening-color-filter")?.value || "all";
  const sortMode = document.getElementById("opening-sort")?.value || "name";

  const visibleOpenings = openingLibrary
    .filter((opening) => {
      if (openingFilter === "favorites" && !favoriteOpenings.has(opening.name))
        return false;
      if (colorFilter !== "all" && opening.color !== colorFilter) return false;
      if (query) {
        const hay = [
          opening.name,
          opening.description,
          ...opening.variations.map((v) => v.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortMode === "mastery") return openingMastery(a) - openingMastery(b);
      if (sortMode === "size") return b.variations.length - a.variations.length;
      return a.name.localeCompare(b.name);
    });

  if (visibleOpenings.length === 0) {
    list.innerHTML = "<p class='empty-favorites'>No openings found.</p>";
    return;
  }

  visibleOpenings.forEach((opening) => {
    const card = document.createElement("article");
    card.className = "opening-card";

    const title = document.createElement("h2");
    title.textContent = opening.name;

    const description = document.createElement("p");
    description.textContent = opening.description;

    const color = document.createElement("span");
    color.className = `opening-color ${opening.color}`;
    color.textContent = opening.color === "white" ? "White" : "Black";

    const mastery = openingMastery(opening);
    const meta = document.createElement("div");
    meta.className = "opening-meta";
    meta.textContent = `${opening.variations.length} variation${opening.variations.length === 1 ? "" : "s"}`;

    const masteryEl = document.createElement("div");
    masteryEl.className = "opening-mastery";
    masteryEl.innerHTML = `<div class="opening-mastery-label"><span>Mastery</span><strong>${mastery}%</strong></div><div class="profile-progress-track"><div class="profile-progress-fill" style="width:${mastery}%"></div></div>`;

    const actions = document.createElement("div");
    actions.className = "opening-card-actions";

    const learnButton = document.createElement("button");
    learnButton.textContent = "Learn";

    const trainButton = document.createElement("button");
    trainButton.textContent = "Train";

    learnButton.addEventListener("click", () => startLearn(opening));
    trainButton.addEventListener("click", () => startTrain(opening));

    actions.append(learnButton, trainButton);
    card.append(
      title,
      createFavoriteButton(opening),
      description,
      color,
      meta,
      masteryEl,
      actions,
    );

    list.append(card);
  });
}

function createFavoriteButton(opening) {
  const button = document.createElement("button");
  button.className = "opening-favorite";
  button.type = "button";
  button.textContent = favoriteOpenings.has(opening.name) ? "★" : "☆";

  button.addEventListener("click", () => {
    if (favoriteOpenings.has(opening.name)) {
      favoriteOpenings.delete(opening.name);
    } else {
      favoriteOpenings.add(opening.name);
    }

    localStorage.setItem(
      "azurite-favorites",
      JSON.stringify([...favoriteOpenings]),
    );
    renderOpenings();
  });

  return button;
}

function renderRepertoireOpening(position) {
  if (!repOpeningEl) return;
  repOpeningEl.classList.remove("dim");

  if (!openingBook) {
    repOpeningEl.textContent = "";
    return;
  }

  const sanMoves = position.history();
  if (sanMoves.length === 0) {
    repOpeningEl.textContent = "Starting position";
    repOpeningEl.classList.add("dim");
    return;
  }

  const hit = openingBook.find(sanMoves, Chess);
  if (!hit) {
    repOpeningEl.textContent = "No named opening";
    repOpeningEl.classList.add("dim");
    return;
  }

  repOpeningEl.innerHTML = `<span class="eco">${hit.eco}</span> <span class="name">${hit.name}</span>`;
}

function renderOpening() {
  if (!openingEl) return;
  openingEl.classList.remove("dim");

  if (!openingBook) {
    openingEl.textContent = "";
    return;
  }

  const sanMoves = view.history();
  if (sanMoves.length === 0) {
    openingEl.textContent = "Starting position";
    openingEl.classList.add("dim");
    return;
  }

  const hit = openingBook.find(sanMoves, Chess);
  if (!hit) {
    openingEl.textContent = "No named opening";
    openingEl.classList.add("dim");
    return;
  }

  openingEl.innerHTML = `<span class="eco">${hit.eco}</span> <span class="name">${hit.name}</span>`;
}

fetch("./assets/openings.json")
  .then((res) => res.json())
  .then((rows) => {
    openingBook = OpeningBook.build(rows, Chess);
    renderOpening();
    renderAnalyseOpening();
  })
  .catch((err) => console.warn("Could not load openings.json", err));

importRepBtnEl?.addEventListener("click", () => {
  pgnFileEl.click();
});

const library = Library.load();
let repNotice = { text: "", isError: false };
let drill = null;
let editor = null; // { rep, isNew } while creating / editing a repertoire by hand
let completedDrillLines = new Set();
let drillLinePath = [];

if (library.active) orientation = library.active.color;

function setNotice(text, isError = false) {
  repNotice = { text, isError };
}

function persist() {
  if (!library.save()) {
    setNotice("Could not save to browser storage (full or blocked).", true);
  }
}

function renderRepertoire() {
  const repertoire = library.active;
  if (undoBtnEl) undoBtnEl.disabled = !!drill;
  if (drillBtnEl) drillBtnEl.hidden = true;

  if (repNoticeEl) {
    repNoticeEl.textContent = repNotice.text;
    repNoticeEl.classList.toggle("error", repNotice.isError);
  }

  if (repNextEl) repNextEl.innerHTML = "";
  if (repCommentEl) repCommentEl.textContent = "";
  if (repTurnEl) {
    repTurnEl.textContent = "";
    repTurnEl.classList.remove("off");
  }
  if (drillActionEl) drillActionEl.hidden = true;

  renderEditorBar();

  if (!repertoire) {
    if (repInfoEl)
      repInfoEl.textContent =
        "No repertoire yet. Create one or import a PGN file to start.";
    return;
  }

  const last = repertoireGame.history({ verbose: true }).at(-1);
  if (last && last.before) {
    const edge = repertoire.getNode(last.before)?.edges.get(last.san);
    if (edge && edge.comment && repCommentEl && !editor)
      repCommentEl.textContent = edge.comment;
  }

  if (drill) {
    renderDrillStatus();
    return;
  }

  const node = repertoire.getNode(repertoireGame.fen());
  if (!node && editor) {
    if (repTurnEl) repTurnEl.textContent = "New position - play a move";
    return;
  }
  if (!node) {
    if (repTurnEl) {
      repTurnEl.textContent = "Out of repertoire";
      repTurnEl.classList.add("off");
    }
    return;
  }
  if (node.edges.size === 0) {
    if (repTurnEl)
      repTurnEl.textContent = editor
        ? "No saved moves here yet - play one"
        : "End of line";
    return;
  }

  if (repTurnEl) {
    repTurnEl.textContent = editor
      ? "Saved moves from here (click to follow)"
      : repertoireGame.turn() === repertoire.color
        ? "Your move"
        : "Opponent's options";
  }

  let first = true;
  for (const edge of node.edges.values()) {
    const btn = document.createElement("button");
    btn.className = "rep-move" + (first ? " main" : "");
    btn.dataset.san = edge.san;
    btn.textContent = edge.san;
    if (edge.comment) btn.title = edge.comment;
    repNextEl?.appendChild(btn);
    first = false;
  }
}

repNextEl?.addEventListener("click", (e) => {
  if (drill) return;
  const btn = e.target.closest(".rep-move");
  if (!btn) return;

  const move = repertoireGame
    .moves({ verbose: true })
    .find((m) => m.san === btn.dataset.san);
  if (!move) return;

  repertoireGame.move({
    from: move.from,
    to: move.to,
    promotion: move.promotion || "q",
  });

  repSelectedSquare = null;
  repLegalMoves = [];
  updateRepertoirePage();
});

// Imports PGN text as a new repertoire. A [Color "black"] header makes it a
// Black repertoire. Returns true when something was imported.
function importRepText(text, defaultName, { ask = true } = {}) {
  const headers = splitGames(text)[0]?.headers ?? {};
  const color = /^b/i.test(headers.Color || "") ? "b" : "w";
  const rep = new Repertoire({ color, name: defaultName });
  const result = importPgn(text, Chess, rep);

  if (result.games === 0 || rep.stats().moves === 0) {
    setNotice(
      result.errors.length
        ? `Nothing imported. ${result.errors[0].message}`
        : "No moves found in that file.",
      true,
    );
    update();
    return false;
  }

  let name = defaultName;
  if (ask) {
    const answer = prompt("Name this repertoire", defaultName);
    if (answer === null) {
      setNotice("Import cancelled.");
      update();
      return false;
    }
    name = answer.trim().slice(0, 60) || defaultName;
  }
  rep.name = name;

  endDrill();
  endEditor();
  library.add(rep);
  orientation = rep.color;

  let msg = `Imported "${rep.name}": ${result.games} game${result.games === 1 ? "" : "s"}, ${rep.stats().moves} moves.`;
  if (result.errors.length) {
    const e = result.errors[0];
    msg +=
      ` ${result.errors.length} problem${result.errors.length === 1 ? "" : "s"}` +
      ` (game ${e.game}: ${e.message}).`;
  }
  setNotice(msg, result.errors.length > 0);
  persist();
  update();
  return true;
}

pgnFileEl?.addEventListener("change", async () => {
  const file = pgnFileEl.files[0];
  pgnFileEl.value = "";
  if (!file) return;
  const defaultName =
    file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Repertoire";
  importRepText(await file.text(), defaultName);
});

// ---- Ready-made repertoires (assets/repertoires/index.json) ----
const presetsBtnEl = document.getElementById("btn-rep-presets");
const presetsBoxEl = document.getElementById("rep-presets");
let presetList = null;

function renderPresets() {
  if (!presetsBoxEl || !presetList) return;
  presetsBoxEl.innerHTML = "";
  let lastGroup = "";
  for (const p of presetList) {
    if (p.group !== lastGroup) {
      lastGroup = p.group;
      const h = document.createElement("h4");
      h.textContent = p.group === "complete" ? "Complete" : "Single openings";
      presetsBoxEl.appendChild(h);
    }
    const added = library.items.some((r) => r.name === p.name);
    const card = document.createElement("div");
    card.className = "rep-preset";
    card.innerHTML =
      `<span class="rep-preset-dot ${p.color}"></span>` +
      `<div class="rep-preset-text"><strong></strong><small></small></div>` +
      `<button type="button"></button>`;
    card.querySelector("strong").textContent = p.name;
    card.querySelector("small").textContent = `${p.moves} moves – ${p.desc}`;
    const btn = card.querySelector("button");
    btn.textContent = added ? "Added" : "Add";
    btn.disabled = added;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "…";
      try {
        const res = await fetch(`./assets/repertoires/${p.file}`);
        if (!res.ok) throw new Error(res.status);
        importRepText(await res.text(), p.name, { ask: false });
      } catch {
        setNotice("Could not load that repertoire.", true);
        update();
      }
      renderPresets();
    });
    presetsBoxEl.appendChild(card);
  }
}

presetsBtnEl?.addEventListener("click", async () => {
  if (!presetsBoxEl) return;
  presetsBoxEl.hidden = !presetsBoxEl.hidden;
  if (presetsBoxEl.hidden) return;
  if (!presetList) {
    try {
      const res = await fetch("./assets/repertoires/index.json");
      presetList = await res.json();
    } catch {
      presetsBoxEl.textContent = "Could not load the list.";
      return;
    }
  }
  renderPresets();
});

// ---------------------------------------------------------------------------
// Repertoire creator / editor: the player builds the tree by playing moves.
// Every move played is stored in the graph right away (and saved). Going back
// and playing another move from an earlier position adds a new variation.
// ---------------------------------------------------------------------------
const repCreateBtnEl = document.getElementById("btn-create-rep");
const repCreateFormEl = document.getElementById("rep-create-form");
const repCreateNameEl = document.getElementById("rep-create-name");
const repCreateWhiteEl = document.getElementById("rep-create-white");
const repCreateBlackEl = document.getElementById("rep-create-black");
const repEditorBarEl = document.getElementById("rep-editor-bar");
const repEditorNameEl = document.getElementById("rep-editor-name");
const repEditorCommentEl = document.getElementById("rep-editor-comment");
let repCreateColor = "w";

function setCreateColor(color) {
  repCreateColor = color;
  repCreateWhiteEl?.classList.toggle("active", color === "w");
  repCreateBlackEl?.classList.toggle("active", color === "b");
}

function resetRepBoardToStart() {
  repertoireGame.reset();
  drillGame.reset();
  repViewPly = null;
  repSelectedSquare = null;
  repLegalMoves = [];
  drillHintSquares = [];
}

function beginEditor(rep, isNew) {
  editor = { rep, isNew };
  resetRepBoardToStart();
  repOrientation = rep.color;
  orientation = rep.color;
  if (repCreateFormEl) repCreateFormEl.hidden = true;
  setNotice("");
  updateRepertoirePage(false);
}

// Leaves edit mode without any extra UI work (callers re-render themselves).
function endEditor() {
  if (!editor) return;
  const { rep, isNew } = editor;
  editor = null;
  if (isNew && rep.stats().moves === 0) {
    library.remove(rep.id); // nothing was entered, do not keep an empty one
    persist();
  }
}

function finishEditor() {
  if (!editor) return;
  const { rep, isNew } = editor;
  const { moves, positions } = rep.stats();
  endEditor();
  resetRepBoardToStart();
  setNotice(
    moves === 0 && isNew
      ? "Nothing was entered, so no repertoire was created."
      : `Saved "${rep.name}": ${moves} moves, ${positions} positions.`,
  );
  persist();
  updateRepertoirePage(false);
}

function editorRecordMove(played) {
  const uci = played.from + played.to + (played.promotion ?? "");
  editor.rep.addMove(played.before, played.san, uci, played.after);
  persist();
}

function editorGoToPly(ply) {
  const total = repertoireGame.history().length;
  if (ply < 0 || ply === total) return;

  if (ply < total) {
    while (repertoireGame.history().length > ply) repertoireGame.undo();
  } else {
    // Going forward follows the main line (first saved move) of the tree.
    const seen = new Set();
    while (repertoireGame.history().length < ply) {
      const node = editor.rep.getNode(repertoireGame.fen());
      const edge = node?.edges.values().next().value;
      if (!edge || seen.has(node.key)) break;
      seen.add(node.key);
      const { from, to, promotion } = parseUci(edge.uci);
      if (!repertoireGame.move({ from, to, promotion })) break;
    }
  }

  repViewPly = null;
  repSelectedSquare = null;
  repLegalMoves = [];
  updateRepertoirePage(false);
}

function currentEditorEdge() {
  const last = repertoireGame.history({ verbose: true }).at(-1);
  if (!editor || !last) return null;
  return editor.rep.getNode(last.before)?.edges.get(last.san) ?? null;
}

function renderEditorBar() {
  if (!repEditorBarEl) return;
  repEditorBarEl.hidden = !editor;
  if (!editor) return;

  if (repEditorNameEl) repEditorNameEl.textContent = editor.rep.name;
  const edge = currentEditorEdge();
  if (repEditorCommentEl) {
    repEditorCommentEl.disabled = !edge;
    if (document.activeElement !== repEditorCommentEl)
      repEditorCommentEl.value = edge?.comment ?? "";
  }
  const del = document.getElementById("rep-editor-delete");
  if (del) del.disabled = !edge;
  renderRepBestControl();
  drawRepBestArrows();
}

repCreateBtnEl?.addEventListener("click", () => {
  if (!repCreateFormEl) return;
  repCreateFormEl.hidden = !repCreateFormEl.hidden;
  if (!repCreateFormEl.hidden) {
    if (repCreateNameEl && !repCreateNameEl.value)
      repCreateNameEl.value = `My repertoire ${library.items.length + 1}`;
    repCreateNameEl?.focus();
    repCreateNameEl?.select();
  }
});
repCreateWhiteEl?.addEventListener("click", () => setCreateColor("w"));
repCreateBlackEl?.addEventListener("click", () => setCreateColor("b"));
document.getElementById("rep-create-cancel")?.addEventListener("click", () => {
  if (repCreateFormEl) repCreateFormEl.hidden = true;
});
function startCreateRepertoire() {
  const name = (repCreateNameEl?.value || "").trim().slice(0, 60);
  const rep = new Repertoire({
    color: repCreateColor,
    name: name || "New repertoire",
  });
  endDrill();
  endEditor();
  library.add(rep);
  library.setActive(rep.id);
  persist();
  if (repCreateNameEl) repCreateNameEl.value = "";
  beginEditor(rep, true);
}
document
  .getElementById("rep-create-start")
  ?.addEventListener("click", startCreateRepertoire);
repCreateNameEl?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startCreateRepertoire();
});

document.getElementById("rep-editor-done")?.addEventListener("click", () => {
  finishEditor();
});
document.getElementById("rep-editor-delete")?.addEventListener("click", () => {
  const last = repertoireGame.history({ verbose: true }).at(-1);
  if (!editor || !last) return;
  if (
    !confirm(
      `Delete ${last.san} and the moves that only follow from it? This cannot be undone.`,
    )
  )
    return;
  editor.rep.removeMove(last.before, last.san);
  repertoireGame.undo();
  repViewPly = null;
  repSelectedSquare = null;
  repLegalMoves = [];
  persist();
  updateRepertoirePage(false);
});
repEditorCommentEl?.addEventListener("input", () => {
  const edge = currentEditorEdge();
  if (!edge) return;
  edge.comment = repEditorCommentEl.value.slice(0, 200);
  persist();
});

const OPPONENT_DELAY_MS = 500;

function endDrill() {
  drillHintSquares = [];
  if (drill && drill.timer) clearTimeout(drill.timer);
  drill = null;
  clearTimeout(drillCompleteTimer);
  drillCompleteTimer = null;

  if (repTurnEl) {
    repTurnEl.classList.remove("your-turn-glow", "off");
    repTurnEl.textContent = "";
  }
}

function getAvailableDrillLines(rep) {
  const startFen = new Chess().fen();
  const lines = [];

  function walk(fen, path, visited) {
    const node = rep.getNode(fen);
    if (!node || node.edges.size === 0) {
      if (path.length > 0) lines.push([...path]);
      return;
    }

    for (const edge of node.edges.values()) {
      const nextPath = [...path, edge.uci];
      const nextVisited = new Set(visited);
      nextVisited.add(node.key);

      if (nextVisited.has(edge.to)) {
        lines.push(nextPath);
        continue;
      }

      walk(edge.to, nextPath, nextVisited);
    }
  }

  walk(startFen, [], new Set());
  return lines;
}

function getLineId(line) {
  return line.join(" ");
}

function startDrill() {
  const rep = library.active;
  if (!rep) return;

  endDrill();
  if (!completedDrillLines) completedDrillLines = new Set();

  repertoireGame.reset();
  drillGame.reset();
  drillHintSquares = [];
  repSelectedSquare = null;
  repLegalMoves = [];
  repViewPly = null;
  orientation = rep.color;

  drill = {
    rep,
    source: "repertoire",
    phase: "your-move",
    mistake: null,
    mistakeCount: 0,
    hintShown: false,
    alternatives: [],
    correctMoves: 0,
    mistakes: 0,
  };

  advanceDrill();
}

function advanceDrill() {
  if (!drill || drill.phase === "complete") return;

  const { rep } = drill;

  if (lineEnded(rep, drillGame.fen())) {
    drill.phase = "complete";
    playSound("promote");
    drill.empty = drillGame.history().length === 0;

    if (drillCompleteTimer) clearTimeout(drillCompleteTimer);
    if (drillCompleteOverlay) drillCompleteOverlay.hidden = true;

    drillCompleteTimer = setTimeout(() => {
      if (drill?.phase === "complete") update();
    }, 400);

    update();
    return;
  }

  if (drillGame.turn() === rep.color) {
    drill.phase = "your-move";
    update();
    return;
  }

  drill.phase = "opponent";
  update();
  drill.timer = setTimeout(() => {
    if (!drill) return;
    drill.timer = null;
    const fenNow = drillGame.fen();
    const edge =
      (settings.smartReview ? pickReplySRS(rep, fenNow) : null) ||
      pickReply(rep, fenNow);
    if (!edge) {
      advanceDrill();
      return;
    }
    const { from, to, promotion } = parseUci(edge.uci);
    const played = drillGame.move({ from, to, promotion });

    if (played) {
      playSound(played.captured ? "capture" : "move");
      drillAnimateNext = true; // rakip hamlesi kayarak gelsin
      update(false);
      advanceDrill();
      if (drill?.phase === "your-move") drillRunPremove();
    }
  }, OPPONENT_DELAY_MS);
}

function onDrillMove(move) {
  if (!drill) return;

  if (judgeMove(drill.rep, move.before, move.san)) {
    srsRecord(
      drill.rep.id,
      move.before,
      drill.mistakeCount === 0 ? "perfect" : "retry",
    );
    renderSrsSummary();
    clearTimeout(drillMistakeTimer);
    drillMistakeTimer = null;

    drill.correctMoves++;
    drill.mistakeCount = 0;
    drill.hintShown = false;
    drillHintSquares = [];
    drill.alternatives = [];
    drill.mistake = null;
    renderDrillAlternatives();

    advanceDrill();
    return;
  }

  drill.mistakes++;
  drill.mistakeCount++;
  if (drill.premoves) drill.premoves.length = 0;
  if (drill.mistakeCount === 1) {
    srsRecord(drill.rep.id, move.before, "fail");
    renderSrsSummary();
  }

  const node = drill.rep.getNode(move.before);
  const correctEdges = node ? [...node.edges.values()] : [];
  const correctEdge = correctEdges[0];

  if (correctEdge) {
    const parsed = parseUci(correctEdge.uci);
    drillHintSquares =
      drill.mistakeCount === 1 ? [parsed.from] : [parsed.from, parsed.to];
  } else {
    drillHintSquares = [];
  }

  if (drill.mistakeCount >= 2) {
    drill.hintShown = true;
    drill.alternatives = correctEdges.slice(0, 2);
  }

  drill.phase = "mistake";
  drill.mistake = move.san;
  playSound("gameover", 2);

  const boardWrap =
    document.querySelector(".board-wrap") ||
    document.querySelector("#rep-board")?.closest(".board-wrap") ||
    document.querySelector("#rep-board")?.parentElement;

  if (boardWrap) {
    boardWrap.classList.remove("board-shake");
    void boardWrap.offsetWidth;
    boardWrap.classList.add("board-shake");
  }

  clearTimeout(drillMistakeTimer);
  drillMistakeTimer = setTimeout(() => {
    if (!drill || drill.phase !== "mistake") return;

    drillGame.undo();
    viewPly = null;
    clearSelection();

    drill.phase = "your-move";
    drill.mistake = null;
    update();

    if (boardWrap) boardWrap.classList.remove("board-shake");
    drillMistakeTimer = null;
  }, 1000);

  update();
}

function retryDrill() {
  if (!drill || drill.phase !== "mistake") return;

  clearTimeout(drillMistakeTimer);
  drillMistakeTimer = null;

  drillGame.undo();
  viewPly = null;
  clearSelection();

  drill.phase = "your-move";
  drill.mistake = null;
  update();
}

function renderDrillStatus() {
  if (!repTurnEl) return;
  repTurnEl.classList.remove("your-turn-glow", "off");

  switch (drill.phase) {
    case "your-move":
      repTurnEl.textContent = "Your turn! Make your repertoire move.";
      repTurnEl.classList.add("your-turn-glow");
      break;
    case "opponent":
      repTurnEl.textContent = "Opponent's move...";
      break;
    case "mistake":
      repTurnEl.textContent = `Mistake: ${drill.mistake} is not in your repertoire.`;
      repTurnEl.classList.add("off");
      if (drillActionEl) {
        drillActionEl.textContent = "Try again";
        drillActionEl.hidden = false;
      }
      break;
    case "complete": {
      const total = drill.correctMoves + drill.mistakes;
      const accuracy = total
        ? Math.round((drill.correctMoves / total) * 100)
        : 100;
      repTurnEl.textContent = drill.empty
        ? "This repertoire has no moves."
        : `Line complete! ${accuracy}% accuracy`;

      if (drillActionEl) {
        drillActionEl.textContent = "Restart";
        drillActionEl.hidden = drill.empty;
      }
      break;
    }
  }
}

drillBtnEl?.addEventListener("click", () => {
  if (drill) {
    endDrill();
    update();
  } else {
    startDrill();
  }
});

// ==========================================
// LICHESS PUZZLE MOTORU & OLAYLAR (GÜNCELLENDİ)
// ==========================================

if (puzzleBoardEl) {
  puzzleBoardEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || puzzleDrag) return;
    if (!currentPuzzle || isPuzzleMistakeState) return;
    if (puzzleFinished || puzzleSolutionPlaying) return;
    if (puzzleViewPly !== null) return; // geçmiş pozisyona bakarken hamle yapılamaz
    const pc = puzzlePremoveCtx();
    if (puzzleGame.turn() !== puzzlePlayerColor && !pc) return;

    const name = puzzleSquareFromPoint(e.clientX, e.clientY);
    if (!name) return;
    e.preventDefault();

    if (puzzleSelectedSquare && puzzleLegalMoves.some((m) => m.to === name)) {
      puzzleUserMove(puzzleSelectedSquare, name, true); // tıkla-tıkla = animasyonlu
      return; // <-- Burada fonksiyon içinde olduğu için hata vermez!
    }

    const activeGame = pc
      ? pmSim(puzzleGame, pc.color, pc.list) || puzzleGame
      : puzzleGame;
    const piece = activeGame.get(name);
    if (piece && piece.color === puzzlePlayerColor) {
      const wasSelected = puzzleSelectedSquare === name;
      puzzleSelectedSquare = name;
      puzzleLegalMoves = pc
        ? pmMoves(activeGame, name)
        : activeGame.moves({ square: name, verbose: true });
      renderPuzzleBoard(false);

      puzzleDrag = {
        from: name,
        piece,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        wasSelected,
        ghost: null,
        size: 0,
      };
      return;
    }

    if (pc) pc.list.length = 0; // boş kareye tıklamak ön hamleleri iptal eder
    puzzleSelectedSquare = null;
    puzzleLegalMoves = [];
    renderPuzzleBoard(false);
  });
}

function puzzleSquareFromPoint(x, y) {
  if (!puzzleBoardEl) return null;
  const rect = puzzleBoardEl.getBoundingClientRect();
  const size = rect.width / 8;
  const col = Math.floor((x - rect.left) / size);
  const row = Math.floor((y - rect.top) / size);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;

  return puzzleOrientation === "w"
    ? FILES[col] + (8 - row)
    : FILES[7 - col] + (row + 1);
}

function setPuzzleHover(name, on) {
  if (!name) return;
  const el = puzzleBoardEl.querySelector(`[data-square="${name}"]`);
  if (el) el.classList.toggle("drag-over", on);
}

function updatePuzzleHover(name) {
  if (name === puzzleHoverSquare) return;
  setPuzzleHover(puzzleHoverSquare, false);
  puzzleHoverSquare = name;
  setPuzzleHover(name, true);
}

window.addEventListener("pointermove", (e) => {
  if (!puzzleDrag) return;

  if (!puzzleDrag.moved) {
    const distance = Math.hypot(
      e.clientX - puzzleDrag.startX,
      e.clientY - puzzleDrag.startY,
    );
    if (distance < DRAG_THRESHOLD) return;

    puzzleDrag.moved = true;
    const size = puzzleBoardEl.getBoundingClientRect().width / 8;
    const ghost = createPieceEl(
      puzzleDrag.piece.color,
      puzzleDrag.piece.type,
      "drag-ghost",
    );
    ghost.style.width = `${size}px`;
    ghost.style.height = `${size}px`;
    ghost.style.transition = "none";
    ghost.style.willChange = "left, top";
    document.body.appendChild(ghost);
    puzzleDrag.ghost = ghost;
    puzzleDrag.size = size;

    const origin = puzzleBoardEl.querySelector(
      `[data-square="${puzzleDrag.from}"] .piece`,
    );
    if (origin) origin.classList.add("dragging");
  }

  if (puzzleDrag.ghost) {
    puzzleDrag.ghost.style.left = `${e.clientX - puzzleDrag.size / 2}px`;
    puzzleDrag.ghost.style.top = `${e.clientY - puzzleDrag.size / 2}px`;
  }

  updatePuzzleHover(puzzleSquareFromPoint(e.clientX, e.clientY));
});

window.addEventListener("pointerup", (e) => endPuzzleDrag(e));
window.addEventListener("pointercancel", (e) => endPuzzleDrag(e, true));

function endPuzzleDrag(e, cancelled = false) {
  if (!puzzleDrag) return;

  const { from, moved, wasSelected, ghost } = puzzleDrag;
  if (ghost) ghost.remove();
  setPuzzleHover(puzzleHoverSquare, false);
  puzzleHoverSquare = null;
  puzzleDrag = null;

  const origin = puzzleBoardEl.querySelector(`[data-square="${from}"] .piece`);
  if (origin) origin.classList.remove("dragging");

  if (!moved) {
    if (wasSelected) {
      puzzleSelectedSquare = null;
      puzzleLegalMoves = [];
      renderPuzzleBoard(false);
    }
    return;
  }

  const target = cancelled ? null : puzzleSquareFromPoint(e.clientX, e.clientY);
  if (target && puzzleLegalMoves.some((m) => m.to === target)) {
    puzzleUserMove(from, target, false); // Sürükle-bırak ile animasyonsuz anında oturma
    return;
  }

  if (target !== from) {
    puzzleSelectedSquare = null;
    puzzleLegalMoves = [];
  }
  renderPuzzleBoard(false);
}
// ==========================================
// BULMACA (PUZZLE) HAMLE LİSTESİ RENDER
// ==========================================

// ==========================================
// LICHESS PUZZLE HAMLE LİSTESİ (DİĞER SAYFALARLA BİREBİR AYNI YAPIDA)
// ==========================================

function renderPuzzleMoves() {
  if (!puzzleMovesEl) return;
  puzzleMovesEl.innerHTML = "";

  if (!currentPuzzle) return;

  const allMoves = [...puzzleHistoryList];
  const activePly = puzzleViewPly ?? allMoves.length;

  for (let i = 0; i < allMoves.length; i += 2) {
    const li = document.createElement("li");

    for (const ply of [i + 1, i + 2]) {
      const san = allMoves[ply - 1];
      if (!san) break;

      const span = document.createElement("span");
      span.className = "move" + (ply === activePly ? " active" : "");
      span.dataset.ply = ply;
      span.textContent = san;
      li.appendChild(span);
    }

    puzzleMovesEl.appendChild(li);
  }

  const activeEl = puzzleMovesEl.querySelector(".move.active");
  if (activeEl) {
    puzzleMovesEl.scrollTop = activeEl.offsetTop - puzzleMovesEl.offsetTop - 10;
  }
}

puzzleMovesEl?.addEventListener("click", (e) => {
  const moveEl = e.target.closest(".move");
  if (!moveEl) return;
  goToPuzzlePly(Number(moveEl.dataset.ply));
});

function puzzleTotalPlies() {
  return puzzleGame.history().length;
}

document.getElementById("puzzle-nav-first")?.addEventListener("click", () => {
  goToPuzzlePly(0);
});
document.getElementById("puzzle-nav-prev")?.addEventListener("click", () => {
  goToPuzzlePly((puzzleViewPly ?? puzzleTotalPlies()) - 1);
});
document.getElementById("puzzle-nav-next")?.addEventListener("click", () => {
  goToPuzzlePly((puzzleViewPly ?? puzzleTotalPlies()) + 1);
});
document.getElementById("puzzle-nav-last")?.addEventListener("click", () => {
  goToPuzzlePly(puzzleTotalPlies());
});

async function initPuzzle() {
  renderPuzzleHistory();
  if (puzzleRatingEl) puzzleRatingEl.textContent = puzzleRating;

  // Sayfaya geri dönünce (örn. Analyse'tan) mevcut puzzle'ı koru
  if (puzzleHasPuzzle) {
    renderPuzzleBoard(false);
    renderPuzzleMoves();
    return;
  }
  await fetchNewPuzzle();
}

// ==========================================
// BULMACA YÜKLEME (1 SÜRE SONRA SON HAMLENİN OYNANMASI VE LİSTEYE EKLENMESİ)
// ==========================================

let puzzleLoadId = 0;
let puzzleFinished = false; // çözüldü ya da çözüm gösterildi
let puzzleHasPuzzle = false; // yüklenmiş bir puzzle var mı (sayfaya dönünce yeniden çekmemek için)
let puzzleSolutionPlaying = false;

function setPuzzleFinished(value) {
  puzzleFinished = value;
  const analyseBtn = document.getElementById("puzzle-btn-analyse");
  const solutionBtn = document.getElementById("puzzle-btn-solution");
  if (analyseBtn) analyseBtn.disabled = !value;
  if (solutionBtn) solutionBtn.disabled = value;
}

// Menüdeki seviye -> Elo aralığı + başlangıçta istenecek Lichess seviyesi
const LICHESS_DIFFICULTIES = [
  "easiest",
  "easier",
  "normal",
  "harder",
  "hardest",
];
const PUZZLE_LEVELS = {
  beginner: { min: 600, max: 1000, api: 0 },
  easy: { min: 1000, max: 1400, api: 1 },
  medium: { min: 1400, max: 1800, api: 2 },
  hard: { min: 1800, max: 2200, api: 3 },
  expert: { min: 2200, max: Infinity, api: 4 },
};
PUZZLE_LEVELS.master = PUZZLE_LEVELS.expert; // menüde "Master" yazıyorsa da çalışsın
const PUZZLE_MAX_ATTEMPTS = 4;
// Belirli bir açılış/varyant seçilince havuz küçük olduğu için aralığa düşen puzzle daha seyrek gelir: daha çok dene
const PUZZLE_MAX_ATTEMPTS_ANGLE = 10;
let puzzleLastInRange = true; // son çekilen puzzle istenen zorluk aralığında mıydı
const PUZZLE_ATTEMPT_DELAY_MS = 500; // istekler arası bekleme (rate limit için)
const PUZZLE_RATE_LIMIT_MS = 60_000; // Lichess 429 verince 1 dakika bekle
let puzzleCooldownUntil = 0;

function puzzleDistanceToRange(rating, level) {
  if (rating < level.min) return level.min - rating;
  if (rating > level.max) return rating - level.max;
  return 0;
}

// Aralıkta bir puzzle bulana kadar dener; gelen rating düşük/yüksekse Lichess seviyesini ayarlar
// Seçili açılış/varyanta göre Lichess "angle" değeri; seçilmediyse "mix" (eski davranış)
function puzzleAngle() {
  const o = document.getElementById("puzzle-opening-select")?.value;
  if (!o || o === "any") return "mix";
  const v = document.getElementById("puzzle-variation-select")?.value;
  return v && v !== "any" ? `${o}_${v}` : o;
}

async function fetchPuzzleInRange(level, loadId, angle = "mix") {
  let apiIndex = level.api;
  let best = null;
  const maxAttempts =
    angle === "mix" ? PUZZLE_MAX_ATTEMPTS : PUZZLE_MAX_ATTEMPTS_ANGLE;
  puzzleLastInRange = true;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      await new Promise((resolve) =>
        setTimeout(resolve, PUZZLE_ATTEMPT_DELAY_MS),
      );
      if (loadId !== puzzleLoadId) return null;
    }

    if (puzzleStatusEl && attempt > 1) {
      puzzleStatusEl.textContent = `Finding a puzzle (${level.min}${Number.isFinite(level.max) ? "–" + level.max : "+"})... ${attempt}/${maxAttempts}`;
    }

    const res = await fetch(
      `https://lichess.org/api/puzzle/next?angle=${encodeURIComponent(angle)}&difficulty=${LICHESS_DIFFICULTIES[apiIndex]}`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );
    if (res.status === 429) {
      puzzleCooldownUntil = Date.now() + PUZZLE_RATE_LIMIT_MS;
      const err = new Error("Rate limited");
      err.rateLimited = true;
      throw err;
    }
    if (res.status === 404 || res.status === 400) {
      const err = new Error("No puzzles for this angle");
      err.noPuzzles = true;
      throw err;
    }
    if (!res.ok) throw new Error("API error " + res.status);

    const data = await res.json();
    if (loadId !== puzzleLoadId) return null;

    const rating = data?.puzzle?.rating;
    if (typeof rating !== "number") {
      if (!best) best = { data, distance: Infinity };
      continue;
    }

    const distance = puzzleDistanceToRange(rating, level);
    if (distance === 0) return data;
    if (!best || distance < best.distance) best = { data, distance };

    // Çok düşükse bir seviye yukarı, çok yüksekse bir seviye aşağı
    if (rating < level.min) apiIndex = Math.min(apiIndex + 1, 4);
    else apiIndex = Math.max(apiIndex - 1, 0);
  }

  puzzleLastInRange = false; // aralıkta puzzle bulunamadı, en yakını verilecek
  return best ? best.data : null;
}

let puzzleCooldownTimer = null;

function showPuzzleCooldown(loadId) {
  clearTimeout(puzzleCooldownTimer);
  const tick = () => {
    if (loadId !== puzzleLoadId) return;
    const left = Math.ceil((puzzleCooldownUntil - Date.now()) / 1000);
    if (left <= 0) {
      fetchNewPuzzle(); // süre doldu, otomatik tekrar dene
      return;
    }
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = `Lichess rate limit reached. Retrying in ${left}s...`;
    puzzleCooldownTimer = setTimeout(tick, 1000);
  };
  tick();
}

async function fetchNewPuzzle() {
  const loadId = ++puzzleLoadId;
  clearTimeout(puzzleCooldownTimer);

  if (puzzleStatusEl)
    puzzleStatusEl.textContent = "Loading puzzle from Lichess...";
  if (puzzleMovesEl) puzzleMovesEl.innerHTML = "";

  puzzleHintStep = 0;
  puzzleSelectedSquare = null;
  puzzleLegalMoves = [];
  puzzleHintUsedInCurrent = false;
  puzzleDrag = null;
  puzzleViewPly = null;
  puzzleScoreRecorded = false;
  isPuzzleMistakeState = false;
  puzzleCorrectSquares = [];
  puzzleMistakeCount = 0;
  puzzleSolutionPlaying = false;
  puzzleHasPuzzle = false;
  setPuzzleFinished(false);
  currentPuzzle = null; // yükleme bitene kadar tahta kilitli
  setPuzzleLoading(true);

  if (Date.now() < puzzleCooldownUntil) {
    setPuzzleLoading(false);
    showPuzzleCooldown(loadId);
    return;
  }

  const difficultySelect = document.getElementById("puzzle-difficulty-select");
  const level = PUZZLE_LEVELS[difficultySelect?.value] || PUZZLE_LEVELS.medium;
  const levelKey = PUZZLE_LEVELS[difficultySelect?.value]
    ? difficultySelect.value
    : "medium";

  try {
    const data = await fetchPuzzleInRange(level, loadId, puzzleAngle());
    if (loadId !== puzzleLoadId) return; // arada skip/yeni istek geldiyse bunu çöpe at
    if (!data) throw new Error("No puzzle returned");

    const puzzleData = data.puzzle;
    if (!puzzleData || !data.game || !data.game.pgn)
      throw new Error("Invalid puzzle data");

    const solution = Array.isArray(puzzleData.solution)
      ? puzzleData.solution
      : String(puzzleData.solution).split(" ");

    // Lichess: oyunun ilk (initialPly + 1) hamlesi oynanır, sonuncusu rakibin hamlesidir.
    const gameFull = new Chess();
    gameFull.loadPgn(data.game.pgn);
    const pgnMoves = gameFull
      .history()
      .slice(0, (puzzleData.initialPly ?? gameFull.history().length - 1) + 1);
    if (!pgnMoves.length) throw new Error("Empty puzzle game");

    // Oyuncunun rengi = rakibin son hamlesinden sonra sırası gelen taraf
    const tempGame = new Chess();
    for (const san of pgnMoves) tempGame.move(san);
    puzzlePlayerColor = tempGame.turn();
    puzzleOrientation = puzzlePlayerColor;

    currentPuzzle = {
      id: puzzleData.id,
      solution,
      rating: puzzleData.rating || puzzleRating,
      levelKey,
    };

    // Tahtayı rakibin son hamlesinden önceki konuma kur
    puzzleGame.reset();
    puzzleHistoryList = [];
    const lastSanMove = pgnMoves.pop();
    for (const san of pgnMoves) {
      puzzleGame.move(san);
      puzzleHistoryList.push(san);
    }

    puzzleSolutionIndex = 0;

    // Rakip hamlesi gelene kadar oyuncu hamle yapmasın
    const lockedPuzzle = currentPuzzle;
    puzzleHasPuzzle = true;
    currentPuzzle = null;

    setPuzzleLoading(false);
    renderPuzzleBoard(false);
    renderPuzzleMoves();

    if (puzzleStatusEl) {
      puzzleStatusEl.textContent = puzzleLastInRange
        ? "Get ready! Opponent is making their move..."
        : `No ${levelKey} puzzle found for this opening, showing the closest one (${puzzleData.rating}). Opponent is making their move...`;
    }

    setTimeout(() => {
      if (loadId !== puzzleLoadId) return;
      currentPuzzle = lockedPuzzle;

      puzzleViewPly = null;
      const played = puzzleGame.move(lastSanMove);
      if (played) {
        puzzleHistoryList.push(played.san);

        if (puzzleGame.isCheckmate()) playSound("gameover");
        else if (puzzleGame.inCheck()) playSound("check");
        else if (played.captured) playSound("capture");
        else playSound("move");

        renderPuzzleBoard(true);
        renderPuzzleMoves();
      }
      currentPuzzle.startPly = puzzleGame.history().length; // Analyse'ta buradan başlatılır
      currentPuzzle.startedAt = Date.now(); // çözme süresi için

      if (puzzleStatusEl) {
        puzzleStatusEl.innerHTML = `Your turn! Find the move for ${puzzlePlayerColor === "w" ? "White" : "Black"}. Puzzle <span class="puzzle-rating-color">${currentPuzzle.rating}</span>`;
      }
    }, 600);
  } catch (error) {
    if (loadId !== puzzleLoadId) return;
    setPuzzleLoading(false);
    console.error("Puzzle fetch error:", error);
    if (error.rateLimited) {
      showPuzzleCooldown(loadId);
      return;
    }
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = error.noPuzzles
        ? "No puzzles found for this opening/variation. Pick another one or set it to Any."
        : "Could not load puzzle. Click Skip.";
  }
}

document.getElementById("puzzle-btn-skip")?.addEventListener("click", () => {
  const overlay = document.getElementById("puzzle-complete-overlay");
  if (overlay) overlay.hidden = true;
  puzzleHintSquares = [];
  fetchNewPuzzle();
});

{
  const sel = document.getElementById("puzzle-difficulty-select");
  if (
    sel &&
    [...sel.options].some((o) => o.value === settings.defaultPuzzleLevel)
  ) {
    sel.value = settings.defaultPuzzleLevel;
  }
  sel?.addEventListener("change", () => fetchNewPuzzle());
}

// Açılış / varyant seçici (boşsa "Any" = eski karışık mod)
{
  const PUZZLE_OPENING_KEY = "azurite-puzzle-opening";
  const openSel = document.getElementById("puzzle-opening-select");
  const varSel = document.getElementById("puzzle-variation-select");
  const varWrap = document.getElementById("puzzle-variation-wrap");

  if (openSel && varSel) {
    for (const o of PUZZLE_OPENINGS) {
      const opt = document.createElement("option");
      opt.value = o.key;
      opt.textContent = o.label;
      openSel.appendChild(opt);
    }

    const fillVariations = (key, keepVar = "any") => {
      const o = PUZZLE_OPENINGS.find((x) => x.key === key);
      varSel.innerHTML = '<option value="any">Any variation</option>';
      for (const v of o?.variations || []) {
        const opt = document.createElement("option");
        opt.value = v.key;
        opt.textContent = v.label;
        varSel.appendChild(opt);
      }
      varSel.value = [...varSel.options].some((x) => x.value === keepVar)
        ? keepVar
        : "any";
      if (varWrap) varWrap.hidden = !o || !o.variations.length;
    };

    const saved = readJson(PUZZLE_OPENING_KEY, {});
    if (PUZZLE_OPENINGS.some((o) => o.key === saved.opening)) {
      openSel.value = saved.opening;
      fillVariations(saved.opening, saved.variation || "any");
    } else {
      fillVariations("any");
    }

    const persist = () =>
      writeJson(PUZZLE_OPENING_KEY, {
        opening: openSel.value,
        variation: varSel.value,
      });

    openSel.addEventListener("change", () => {
      fillVariations(openSel.value);
      persist();
      fetchNewPuzzle();
    });
    varSel.addEventListener("change", () => {
      persist();
      fetchNewPuzzle();
    });
  }
}

function showPuzzleCompletePopup() {
  const overlay = document.getElementById("puzzle-complete-overlay");
  if (!overlay) return;

  // Bulmaca bittiğinde ve pop-up çıktığında promote sesi çalar
  playSound("promote");

  if (settings.autoNextPuzzle) {
    puzzleHintSquares = [];
    setTimeout(() => fetchNewPuzzle(), 900);
    return;
  }

  overlay.removeAttribute("hidden");
}

document.getElementById("puzzle-btn-next")?.addEventListener("click", () => {
  const overlay = document.getElementById("puzzle-complete-overlay");
  if (overlay) {
    overlay.hidden = true;
  }
  puzzleHintSquares = [];
  fetchNewPuzzle();
});

document.getElementById("puzzle-btn-close")?.addEventListener("click", () => {
  const overlay = document.getElementById("puzzle-complete-overlay");
  if (overlay) {
    overlay.hidden = true;
  }
});

let puzzleMistakeCount = 0;

// Elo formülü: puzzle'ın ratingi ile oyuncunun ratingi arasındaki farka göre
const PUZZLE_K_WIN = 64;
const PUZZLE_K_LOSS = 64;

function puzzleRatingDelta(won) {
  const opponent = currentPuzzle?.rating || puzzleRating;
  const expected = 1 / (1 + Math.pow(10, (opponent - puzzleRating) / 400));
  const raw = (won ? PUZZLE_K_WIN : PUZZLE_K_LOSS) * ((won ? 1 : 0) - expected);
  const rounded = Math.round(raw);
  if (rounded === 0) return won ? 1 : -1; // en az 1 puan değişsin
  return rounded;
}
let puzzleHintSquares = [];

// Kullanıcı hamlesi: terfi seçimi açıksa önce taş sor, sonra hamleyi uygula
function puzzleUserMove(from, to, animate, premovePromo = null) {
  const pc = puzzlePremoveCtx();
  const baseGame = pc
    ? pmSim(puzzleGame, pc.color, pc.list) || puzzleGame
    : puzzleGame;
  if (
    !premovePromo &&
    settings.promotionAsk &&
    isPromotionMove(baseGame, from, to)
  ) {
    pickPromotion(baseGame, from, to).then((p) => {
      if (p && pc) {
        pmQueue(pc.list, from, to, p);
        puzzleSelectedSquare = null;
        puzzleLegalMoves = [];
        renderPuzzleBoard(false);
      } else if (p) executePuzzleMove(from, to, animate, p);
      else {
        puzzleSelectedSquare = null;
        puzzleLegalMoves = [];
        renderPuzzleBoard(false);
      }
    });
    return;
  }
  if (pc) {
    pmQueue(pc.list, from, to, null);
    puzzleSelectedSquare = null;
    puzzleLegalMoves = [];
    renderPuzzleBoard(false);
    return;
  }
  executePuzzleMove(from, to, animate, premovePromo);
}

// chosenPromo: kullanıcı terfi taşı seçtiyse (yalnızca "terfi seç" ayarı açıkken)
function executePuzzleMove(from, to, animate = true, chosenPromo = null) {
  puzzleViewPly = null;
  const moveUci = from + to;
  const expectedUci = currentPuzzle.solution[puzzleSolutionIndex];
  const promoOk =
    !chosenPromo || !expectedUci[4] || chosenPromo === expectedUci[4];

  if (
    promoOk &&
    (moveUci === expectedUci || moveUci.slice(0, 4) === expectedUci.slice(0, 4))
  ) {
    // ------------------------------------------
    // DOĞRU HAMLE
    // ------------------------------------------
    const played = puzzleGame.move({
      from,
      to,
      promotion: chosenPromo || expectedUci[4] || "q",
    });

    if (played) {
      puzzleHistoryList.push(played.san);
    }

    puzzleCorrectSquares = [from, to];

    clearTimeout(puzzleCorrectTimer);
    puzzleCorrectTimer = setTimeout(() => {
      puzzleCorrectSquares = [];
      renderPuzzleBoard(false);
    }, 350);

    if (puzzleGame.isCheckmate()) {
      playSound("gameover");
    } else if (puzzleGame.inCheck()) {
      playSound("check");
    } else if (played.captured) {
      playSound("capture");
    } else {
      playSound("move");
    }

    puzzleSelectedSquare = null;
    puzzleLegalMoves = [];
    puzzleSolutionIndex++;
    puzzleMistakeCount = 0; // DÜZELTİldİ: puzzleMistakeCount kullanıldı

    renderPuzzleBoard(animate);
    renderPuzzleMoves();

    if (puzzleSolutionIndex >= currentPuzzle.solution.length) {
      if (puzzleStatusEl)
        puzzleStatusEl.innerHTML = `Puzzle<span class="puzzle-rating-color"> ${currentPuzzle.rating}</span> Solved! Great job!`;

      if (!puzzleScoreRecorded) {
        const ratingChange = puzzleHintUsedInCurrent
          ? 0
          : puzzleRatingDelta(true);
        recordPuzzleResult(true, ratingChange, puzzleHintUsedInCurrent);
        puzzleScoreRecorded = true;
      }
      setPuzzleFinished(true);

      setTimeout(() => {
        showPuzzleCompletePopup();
      }, 400);
      return;
    }

    if (puzzleStatusEl)
      puzzleStatusEl.textContent = "Correct! Opponent is responding...";

    const replyLoadId = puzzleLoadId;
    puzzleOppWaitId = replyLoadId; // rakip cevap verirken ön hamle yapılabilir
    setTimeout(() => {
      puzzleOppWaitId = -1;
      if (replyLoadId !== puzzleLoadId || !currentPuzzle || puzzleFinished)
        return;
      const replyUci = currentPuzzle.solution[puzzleSolutionIndex];
      if (replyUci) {
        const rFrom = replyUci.slice(0, 2);
        const rTo = replyUci.slice(2, 4);
        const rPromo = replyUci[4] || "q";

        const replyPlayed = puzzleGame.move({
          from: rFrom,
          to: rTo,
          promotion: rPromo,
        });

        puzzleViewPly = null;
        if (replyPlayed) {
          puzzleHistoryList.push(replyPlayed.san);
        }
        puzzleSolutionIndex++;

        if (puzzleGame.isCheckmate()) playSound("gameover");
        else if (puzzleGame.inCheck()) playSound("check");
        else if (replyPlayed.captured) playSound("capture");
        else playSound("move");

        renderPuzzleBoard(true); // Rakibin hamlesi normal animasyonlu gelebilir
        renderPuzzleMoves();

        if (puzzleSolutionIndex >= currentPuzzle.solution.length) {
          if (puzzleStatusEl)
            puzzleStatusEl.textContent = "Puzzle Solved! Great job!";

          if (!puzzleScoreRecorded) {
            const ratingChange = puzzleHintUsedInCurrent
              ? 0
              : puzzleRatingDelta(true);
            recordPuzzleResult(true, ratingChange, puzzleHintUsedInCurrent);
            puzzleScoreRecorded = true;
          }
          setPuzzleFinished(true);

          setTimeout(() => {
            showPuzzleCompletePopup();
          }, 1000);
          return;
        }

        if (puzzleStatusEl)
          puzzleStatusEl.textContent = "Your turn. Find the next move.";
        puzzleRunPremove();
      }
    }, 600);
  } else {
    // ------------------------------------------
    // YANLIŞ HAMLE
    // ------------------------------------------
    isPuzzleMistakeState = true;
    if (puzzlePremQ.id === puzzleLoadId) puzzlePremQ.list.length = 0;
    playSound("gameover", 2);

    puzzleGame.move({ from, to, promotion: chosenPromo || "q" });

    const boardWrap =
      puzzleBoardEl.closest(".board-wrap") || puzzleBoardEl.parentElement;
    if (boardWrap) {
      boardWrap.classList.remove("board-shake");
      void boardWrap.offsetWidth;
      boardWrap.classList.add("board-shake");
    }

    const lossDelta = puzzleRatingDelta(false);
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = puzzleScoreRecorded
        ? "Incorrect move! Try again."
        : puzzleHintUsedInCurrent
          ? "Incorrect move! (No Elo change). Try again."
          : `Incorrect move! (${lossDelta} Elo). Try again.`;

    if (!puzzleScoreRecorded) {
      recordPuzzleResult(false, lossDelta, puzzleHintUsedInCurrent);
      puzzleScoreRecorded = true;
    }

    renderPuzzleBoard(animate);

    const mistakeLoadId = puzzleLoadId;
    setTimeout(() => {
      if (mistakeLoadId !== puzzleLoadId) return;
      puzzleGame.undo();
      puzzleSelectedSquare = null;
      puzzleLegalMoves = [];
      isPuzzleMistakeState = false;
      renderPuzzleBoard(false);

      if (boardWrap) boardWrap.classList.remove("board-shake");
      if (puzzleStatusEl)
        puzzleStatusEl.textContent = "Your turn. Try the correct move.";
    }, 600);
  }
}
document
  .getElementById("puzzle-btn-solution")
  ?.addEventListener("click", async () => {
    if (!currentPuzzle || puzzleFinished || puzzleSolutionPlaying) return;
    if (isPuzzleMistakeState) return;

    const loadId = puzzleLoadId;
    puzzleSolutionPlaying = true;
    puzzleViewPly = null;
    puzzleSelectedSquare = null;
    puzzleLegalMoves = [];
    puzzleHintSquares = [];

    // Çözümü görmek Hint gibi: Elo değişmez (daha önce yanlış yapıldıysa o kayıt zaten işlendi)
    puzzleHintUsedInCurrent = true;
    if (!puzzleScoreRecorded) {
      recordPuzzleResult(false, 0, true);
      puzzleScoreRecorded = true;
    }
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = "Showing the solution... (No Elo change)";
    renderPuzzleBoard(false);

    while (puzzleSolutionIndex < currentPuzzle.solution.length) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (loadId !== puzzleLoadId) return; // skip / yeni puzzle geldi

      const uci = currentPuzzle.solution[puzzleSolutionIndex];
      const played = puzzleGame.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4] || "q",
      });
      puzzleSolutionIndex++;
      if (!played) continue;

      puzzleHistoryList.push(played.san);
      playSoundForMove(played);
      renderPuzzleBoard(true);
      renderPuzzleMoves();
    }

    puzzleSolutionPlaying = false;
    setPuzzleFinished(true);
    if (puzzleStatusEl)
      puzzleStatusEl.textContent =
        "Solution shown. You can analyse this puzzle.";
  });

document.getElementById("puzzle-btn-analyse")?.addEventListener("click", () => {
  if (!puzzleFinished || !currentPuzzle) return;

  const chess = new Chess();
  for (const san of puzzleGame.history()) chess.move(san);
  const startPly = currentPuzzle.startPly ?? 0;

  showPage("analyse");
  history.replaceState(null, "", "#analyse");
  loadAnalyseGame(chess.pgn(), puzzlePlayerColor);
  goToAnalysePly(startPly, false); // puzzle'ın başladığı pozisyondan başla
});

document.getElementById("puzzle-btn-hint")?.addEventListener("click", () => {
  if (!currentPuzzle || puzzleFinished || puzzleSolutionPlaying) return;
  const nextCorrectUci = currentPuzzle.solution[puzzleSolutionIndex];
  if (!nextCorrectUci) return;

  const from = nextCorrectUci.slice(0, 2);
  const to = nextCorrectUci.slice(2, 4);

  puzzleHintUsedInCurrent = true;
  puzzleHintStep++;

  const fromSquare = puzzleBoardEl.querySelector(`[data-square="${from}"]`);
  if (fromSquare) fromSquare.classList.add("drill-hint");

  if (puzzleHintStep >= 2) {
    const toSquare = puzzleBoardEl.querySelector(`[data-square="${to}"]`);
    if (toSquare) toSquare.classList.add("drill-hint");
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = `Hint (No Elo change): Move from ${from} to ${to}`;
  } else {
    if (puzzleStatusEl)
      puzzleStatusEl.textContent = `Hint (No Elo change): Move the piece on ${from}`;
  }
});

function recordPuzzleResult(won, ratingChange, usedHint = false) {
  const ratingBefore = puzzleRating;
  if (!usedHint && ratingChange !== 0) {
    puzzleRating += ratingChange;
    if (puzzleRating < 400) puzzleRating = 400;
    if (puzzleRatingEl) puzzleRatingEl.textContent = puzzleRating;
    localStorage.setItem("azurite-puzzle-rating", puzzleRating);
  }

  const resultObj = {
    won,
    change: usedHint ? 0 : ratingChange,
    hint: usedHint,
  };
  puzzleHistory.unshift(resultObj);
  if (puzzleHistory.length > 10) puzzleHistory.pop();

  localStorage.setItem("azurite-puzzle-history", JSON.stringify(puzzleHistory));
  renderPuzzleHistory();
  recordPuzzleStats(won, usedHint, puzzleRating - ratingBefore);
  track("puzzle", {
    won,
    hint: usedHint,
    level: currentPuzzle?.levelKey,
    rating: puzzleRating,
  });
}

// ==========================================
// PUZZLE İSTATİSTİKLERİ (Profile sayfası)
// ==========================================
const PUZZLE_STATS_KEY = "azurite-puzzle-stats";
const PUZZLE_RATING_HISTORY_MAX = 100;
const PUZZLE_LEVEL_LABELS = {
  beginner: "Beginner (600–1000)",
  easy: "Easy (1000–1400)",
  medium: "Medium (1400–1800)",
  hard: "Hard (1800–2200)",
  expert: "Master (2200+)",
};

function defaultPuzzleStats() {
  return {
    ratingHistory: [{ r: puzzleRating, t: Date.now() }],
    played: 0,
    solved: 0,
    failed: 0,
    hinted: 0,
    bestRating: puzzleRating,
    streak: 0,
    bestStreak: 0,
    levels: {},
  };
}

function loadPuzzleStats() {
  try {
    const saved = JSON.parse(localStorage.getItem(PUZZLE_STATS_KEY));
    if (saved && Array.isArray(saved.ratingHistory)) {
      return { ...defaultPuzzleStats(), ...saved };
    }
  } catch {}
  return defaultPuzzleStats();
}

let puzzleStats = loadPuzzleStats();

// Detaylı puzzle kayıt defteri (cihazda, localStorage): her puzzle için bir satır
const PUZZLE_LOG_KEY = "azurite-puzzle-log";
const PUZZLE_LOG_MAX = 500;

function loadPuzzleLog() {
  try {
    const saved = JSON.parse(localStorage.getItem(PUZZLE_LOG_KEY));
    if (Array.isArray(saved)) return saved;
  } catch {}
  return [];
}

let puzzleLog = loadPuzzleLog();

function savePuzzleLog() {
  try {
    localStorage.setItem(PUZZLE_LOG_KEY, JSON.stringify(puzzleLog));
  } catch {}
}

function savePuzzleStats() {
  try {
    localStorage.setItem(PUZZLE_STATS_KEY, JSON.stringify(puzzleStats));
  } catch {}
}

function recordPuzzleStats(won, usedHint, ratingChange = 0) {
  const st = puzzleStats;
  st.played++;
  if (won) st.solved++;
  else st.failed++;
  if (usedHint) st.hinted++;

  // Seri: yardımsız çözülen puzzle'lar. Yanlış ya da hint kullanımı seriyi bozar.
  if (won && !usedHint) {
    st.streak++;
    st.bestStreak = Math.max(st.bestStreak, st.streak);
  } else {
    st.streak = 0;
  }

  st.bestRating = Math.max(st.bestRating, puzzleRating);
  st.ratingHistory.push({ r: puzzleRating, t: Date.now() });
  if (st.ratingHistory.length > PUZZLE_RATING_HISTORY_MAX) {
    st.ratingHistory.splice(
      0,
      st.ratingHistory.length - PUZZLE_RATING_HISTORY_MAX,
    );
  }

  const key =
    currentPuzzle?.levelKey === "master" ? "expert" : currentPuzzle?.levelKey;
  if (key) {
    const lv = (st.levels[key] ||= { played: 0, solved: 0 });
    lv.played++;
    if (won) lv.solved++;
  }

  savePuzzleStats();
  try {
    lbPush();
  } catch {}

  const startedAt = currentPuzzle?.startedAt;
  puzzleLog.unshift({
    id: currentPuzzle?.id ?? null,
    puzzleRating: currentPuzzle?.rating ?? null,
    level: key ?? null,
    won,
    hint: !!usedHint,
    change: ratingChange,
    ratingAfter: puzzleRating,
    t: Date.now(),
    ms: startedAt ? Math.min(Date.now() - startedAt, 3_600_000) : null,
  });
  if (puzzleLog.length > PUZZLE_LOG_MAX) puzzleLog.length = PUZZLE_LOG_MAX;
  savePuzzleLog();

  addToday();
  renderDaily();
}

function setPuzzleLoading(on) {
  document.getElementById("puzzle-board")?.classList.toggle("is-loading", on);
}

function formatDuration(ms) {
  if (ms == null) return "–";
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = String(total % 60).padStart(2, "0");
  return `${m}:${sec}`;
}

let puzzleLogFilter = "all";
let puzzleLogVisible = 20;

function renderPuzzleLog() {
  const body = document.getElementById("puzzle-log-body");
  const moreBtn = document.getElementById("puzzle-log-more");
  const emptyEl = document.getElementById("puzzle-log-empty");
  if (!body) return;

  const rows = puzzleLog.filter((e) => {
    if (puzzleLogFilter === "solved") return e.won && !e.hint;
    if (puzzleLogFilter === "failed") return !e.won;
    if (puzzleLogFilter === "hint") return e.hint;
    return true;
  });

  body.innerHTML = "";
  rows.slice(0, puzzleLogVisible).forEach((e) => {
    const tr = document.createElement("tr");
    const date = new Date(e.t).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const result = e.hint ? "Hint" : e.won ? "Solved" : "Failed";
    const resultClass = e.hint ? "hint" : e.won ? "win" : "loss";
    const change = e.hint ? "0" : `${e.change > 0 ? "+" : ""}${e.change}`;
    const levelLabel = (PUZZLE_LEVEL_LABELS[e.level] || "–").split(" (")[0];

    const idCell = e.id
      ? `<a href="https://lichess.org/training/${encodeURIComponent(e.id)}" target="_blank" rel="noopener noreferrer">${e.id}</a>`
      : "–";

    tr.innerHTML = `
      <td>${date}</td>
      <td>${idCell}</td>
      <td>${e.puzzleRating ?? "–"}</td>
      <td>${levelLabel}</td>
      <td><span class="log-result ${resultClass}">${result}</span></td>
      <td class="log-change ${e.change > 0 ? "up" : e.change < 0 ? "down" : ""}">${change}</td>
      <td>${formatDuration(e.ms)}</td>`;
    body.appendChild(tr);
  });

  if (emptyEl) emptyEl.hidden = rows.length > 0;
  if (moreBtn) moreBtn.hidden = rows.length <= puzzleLogVisible;
}

function renderPuzzleChart(history) {
  const el = document.getElementById("profile-puzzle-chart");
  if (!el) return;

  if (history.length < 2) {
    el.innerHTML =
      '<p class="profile-empty">Solve a few puzzles to see your rating graph.</p>';
    return;
  }

  // Gerçek piksel boyutu: geniş ekranda yazılar büyümesin
  const W = el.clientWidth > 0 ? Math.max(300, el.clientWidth - 28) : 600;
  const H = 190;
  const padL = 40;
  const padR = 12;
  const padT = 10;
  const padB = 32;

  const values = history.map((p) => p.r);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 40) {
    min -= 20;
    max += 20;
  }
  const span = max - min;
  min -= span * 0.1;
  max += span * 0.1;

  const x = (i) => padL + (i / (history.length - 1)) * (W - padL - padR);
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);

  const line = history
    .map((p, i) => `${x(i).toFixed(1)},${y(p.r).toFixed(1)}`)
    .join(" ");
  const area = `${padL},${H - padB} ${line} ${x(history.length - 1).toFixed(1)},${H - padB}`;

  const ticks = [min, (min + max) / 2, max].map((v) => Math.round(v));
  const grid = ticks
    .map(
      (v) => `
      <line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="chart-grid"/>
      <text x="${padL - 6}" y="${y(v) + 4}" class="chart-label" text-anchor="end">${v}</text>`,
    )
    .join("");

  // Tarih ekseni: ilk ve son nokta (gün + ay + yıl) ile ay/yıl değişimleri
  const last = history.length - 1;
  const fullDate = (t) =>
    new Date(t).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const candidates = [{ i: 0, label: fullDate(history[0].t), anchor: "start" }];
  let prevMonthKey = (() => {
    const d = new Date(history[0].t);
    return d.getFullYear() * 12 + d.getMonth();
  })();
  for (let i = 1; i < last; i++) {
    const d = new Date(history[i].t);
    const key = d.getFullYear() * 12 + d.getMonth();
    if (key !== prevMonthKey) {
      const newYear = d.getMonth() === 0;
      candidates.push({
        i,
        label: d.toLocaleDateString(undefined, {
          month: "short",
          year: newYear ? "numeric" : undefined,
        }),
        anchor: "middle",
      });
      prevMonthKey = key;
    }
  }
  candidates.push({ i: last, label: fullDate(history[last].t), anchor: "end" });

  // Üst üste binmeyi önle: ilk ve son etiket korunur, aradakiler yeterince uzaksa kalır
  const MIN_GAP = 72;
  const kept = [];
  for (const tick of candidates) {
    const isLast = tick.i === last;
    const px = x(tick.i);
    const prev = kept[kept.length - 1];
    if (!prev || px - x(prev.i) >= MIN_GAP) {
      kept.push(tick);
    } else if (isLast) {
      // son etiket için yer aç: önceki (ilk değilse) etiketi at
      if (kept.length > 1) kept.pop();
      if (!kept.length || px - x(kept[kept.length - 1].i) >= MIN_GAP)
        kept.push(tick);
    }
  }

  const dateAxis = kept
    .map(
      (t) => `
      <line x1="${x(t.i).toFixed(1)}" x2="${x(t.i).toFixed(1)}" y1="${H - padB}" y2="${H - padB + 4}" class="chart-grid" style="stroke-dasharray:none"/>
      <text x="${x(t.i).toFixed(1)}" y="${H - padB + 15}" class="chart-label" text-anchor="${t.anchor}">${t.label}</text>`,
    )
    .join("");

  const dots = history
    .map((p, i) => {
      const isLast = i === history.length - 1;
      const short = new Date(p.t).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      });
      const cx = x(i).toFixed(1);
      const cy = y(p.r).toFixed(1);
      const prevR = i > 0 ? history[i - 1].r : null;
      const diff = prevR === null ? "" : p.r - prevR;
      return `<g class="chart-pt" data-r="${p.r}" data-d="${short}" data-diff="${diff}">
        <circle cx="${cx}" cy="${cy}" r="${isLast ? 5 : 3}" class="${isLast ? "chart-dot-last" : "chart-dot"}"/>
        <circle cx="${cx}" cy="${cy}" r="${isLast ? 9 : 8}" class="chart-hit"/>
      </g>`;
    })
    .join("");

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="rating-chart" role="img" aria-label="Puzzle rating history">
      ${grid}
      <polygon points="${area}" class="chart-area"/>
      <polyline points="${line}" class="chart-line"/>
      ${dots}
      ${dateAxis}
    </svg>
    <div class="chart-tip" hidden></div>`;

  if (!el.dataset.tipBound) {
    el.dataset.tipBound = "1";
    const tipOf = () => el.querySelector(".chart-tip");
    const hide = () => {
      const tip = tipOf();
      if (tip) tip.hidden = true;
      el.querySelectorAll(".chart-pt.is-hot").forEach((n) =>
        n.classList.remove("is-hot"),
      );
    };
    const show = (g) => {
      const tip = tipOf();
      if (!tip) return;
      hide();
      g.classList.add("is-hot");
      const diff = g.dataset.diff;
      const dn = diff === "" ? null : Number(diff);
      const delta =
        dn === null || dn === 0
          ? ""
          : `<span class="chart-tip-d ${dn > 0 ? "up" : "down"}">${dn > 0 ? "+" : ""}${dn}</span>`;
      tip.innerHTML = `<b>${g.dataset.r}</b>${delta}<small>${g.dataset.d}</small>`;
      tip.hidden = false;
      const er = el.getBoundingClientRect();
      const dr = g.querySelector("circle").getBoundingClientRect();
      const cxp = dr.left + dr.width / 2 - er.left;
      const cyp = dr.top - er.top;
      const half = tip.offsetWidth / 2;
      const left = Math.min(Math.max(cxp, half + 4), el.clientWidth - half - 4);
      tip.style.left = left + "px";
      const above = cyp - tip.offsetHeight - 8;
      tip.style.top = (above < 0 ? cyp + dr.height + 8 : above) + "px";
    };
    el.addEventListener("mouseover", (e) => {
      const g = e.target.closest?.(".chart-pt");
      if (g) show(g);
    });
    el.addEventListener("mouseout", (e) => {
      if (e.target.closest?.(".chart-pt")) hide();
    });
    el.addEventListener("click", (e) => {
      const g = e.target.closest?.(".chart-pt");
      if (g) show(g);
      else hide();
    });
    document.addEventListener("click", (e) => {
      if (!el.contains(e.target)) hide();
    });
  }
}

function renderPuzzleProfile() {
  const st = puzzleStats;
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };

  set("pp-rating", puzzleRating);
  set("pp-best", Math.max(st.bestRating, puzzleRating));
  set("pp-solved", `${st.solved} / ${st.played}`);
  set(
    "pp-rate",
    st.played ? `${Math.round((st.solved / st.played) * 100)}%` : "–",
  );
  set("pp-streak", st.streak);
  set("pp-best-streak", st.bestStreak);
  set("pp-hints", st.hinted);

  const timed = puzzleLog.filter((e) => e.ms != null).slice(0, 50);
  set(
    "pp-time",
    timed.length
      ? formatDuration(timed.reduce((sum, e) => sum + e.ms, 0) / timed.length)
      : "–",
  );

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  set("pp-today", puzzleLog.filter((e) => e.t >= startOfDay.getTime()).length);

  renderPuzzleLog();

  renderPuzzleChart(st.ratingHistory);

  const levelsEl = document.getElementById("profile-puzzle-levels");
  if (levelsEl) {
    levelsEl.innerHTML = "";
    for (const [key, label] of Object.entries(PUZZLE_LEVEL_LABELS)) {
      const lv = st.levels[key] || { played: 0, solved: 0 };
      const percent = lv.played ? Math.round((lv.solved / lv.played) * 100) : 0;

      const row = document.createElement("div");
      row.className = "profile-variation-row";
      row.innerHTML = `
        <div class="profile-variation-header">
          <span>${label}</span>
          <span>${lv.solved} / ${lv.played}${lv.played ? ` · ${percent}%` : ""}</span>
        </div>
        <div class="profile-progress-track">
          <div class="profile-progress-fill" style="width:${percent}%"></div>
        </div>`;
      levelsEl.appendChild(row);
    }
  }
}

// ---------- Ayarlar paneli ----------
function initSettingsPanel() {
  const volumeEl = document.getElementById("setting-volume");
  const volumeValueEl = document.getElementById("setting-volume-value");
  const muteEl = document.getElementById("setting-mute");
  const resetBtn = document.getElementById("btn-reset-puzzle-stats");

  const musicVolumeEl = document.getElementById("setting-music-volume");
  const musicVolumeValueEl = document.getElementById(
    "setting-music-volume-value",
  );

  const sync = () => {
    if (volumeEl) volumeEl.value = Math.round(settings.volume * 100);
    if (volumeValueEl)
      volumeValueEl.textContent = settings.muted
        ? "Muted"
        : `${Math.round(settings.volume * 100)}%`;

    // Müzik ses senkronizasyonu
    if (musicVolumeEl)
      musicVolumeEl.value = Math.round(settings.musicVolume * 100);
    if (musicVolumeValueEl)
      musicVolumeValueEl.textContent = settings.muted
        ? "Muted"
        : `${Math.round(settings.musicVolume * 100)}%`;

    if (muteEl) muteEl.checked = settings.muted;
    if (volumeEl) volumeEl.disabled = settings.muted;
    if (musicVolumeEl) musicVolumeEl.disabled = settings.muted;
  };
  sync();

  musicVolumeEl?.addEventListener("input", () => {
    settings.musicVolume = Number(musicVolumeEl.value) / 100;
    saveSettings();
    updateBgmState();
    sync();
  });
  volumeEl?.addEventListener("input", () => {
    settings.volume = Number(volumeEl.value) / 100;
    saveSettings();
    sync();
  });
  volumeEl?.addEventListener("change", () => playSound("move")); // sesi duyup ayarla

  muteEl?.addEventListener("change", () => {
    settings.muted = muteEl.checked;
    saveSettings();
    sync();
  });

  // ---------- Oyun / analiz ayarları ----------
  const bindSelect = (id, key, parse = (v) => v) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = String(settings[key]);
    el.addEventListener("change", () => {
      settings[key] = parse(el.value);
      saveSettings();
    });
  };
  const bindCheck = (id, key, after) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.checked = !!settings[key];
    el.addEventListener("change", () => {
      settings[key] = el.checked;
      saveSettings();
      applyAppearance();
      after?.();
    });
  };
  bindSelect("setting-review-depth", "reviewDepth", Number);
  bindSelect("setting-live-depth", "liveDepth", Number);
  bindSelect("setting-anim-speed", "animSpeed");
  bindSelect("setting-default-puzzle", "defaultPuzzleLevel");
  bindCheck("setting-coords", "showCoords");
  bindCheck("setting-legal-dots", "showLegalDots");
  bindCheck("setting-last-move", "showLastMove");
  bindCheck("setting-auto-next", "autoNextPuzzle");
  bindCheck("setting-promo-ask", "promotionAsk");

  // Ön hamle (premove) ayarları: ayrı anahtarda saklanır
  {
    const on = document.getElementById("setting-premove");
    const multi = document.getElementById("setting-premove-multi");
    const sync = () => {
      const o = premoveOpts();
      if (on) on.checked = o.on;
      if (multi) {
        multi.checked = o.multi;
        multi.disabled = !o.on;
      }
    };
    const save = (patch) => {
      writeJson(PREMOVE_KEY, { ...premoveOpts(), ...patch });
      sync();
      pmEnforce();
    };
    on?.addEventListener("change", () => save({ on: on.checked }));
    multi?.addEventListener("change", () => save({ multi: multi.checked }));
    sync();
  }

  // Ok rengi
  {
    const sel = document.getElementById("setting-arrow-color");
    const custom = document.getElementById("setting-arrow-custom");
    const sync = () => {
      if (custom) custom.hidden = settings.arrowColor !== "custom";
    };
    if (sel) {
      sel.value = settings.arrowColor;
      sel.addEventListener("change", () => {
        settings.arrowColor = sel.value;
        saveSettings();
        applyAppearance();
        sync();
      });
    }
    if (custom) {
      custom.value = settings.arrowCustom;
      custom.addEventListener("input", () => {
        settings.arrowCustom = custom.value;
        saveSettings();
        applyAppearance();
      });
    }
    sync();
  }
  bindCheck("setting-smart-review", "smartReview", () => renderSrsSummary());

  // ---------- Görünüm kontrolleri ----------
  const themeGrid = document.getElementById("theme-swatches");
  const boardGrid = document.getElementById("board-swatches");
  const accentInput = document.getElementById("setting-accent");
  const lightInput = document.getElementById("setting-light");
  const darkInput = document.getElementById("setting-dark");

  const renderAppearance = () => {
    if (themeGrid) {
      themeGrid.innerHTML = "";
      for (const [key, theme] of Object.entries(THEMES)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "swatch" + (settings.theme === key ? " active" : "");
        btn.setAttribute("aria-pressed", settings.theme === key);
        btn.innerHTML = `<span class="swatch-preview" style="background: linear-gradient(135deg, ${theme.vars["--panel"]} 50%, ${theme.vars["--accent-strong"]} 50%); border-color: ${theme.vars["--panel-border"]}"></span><span>${theme.name}</span>`;
        btn.addEventListener("click", () => {
          settings.theme = key;
          settings.customAccent = null;
          saveSettings();
          applyAppearance();
          renderAppearance();
        });
        themeGrid.appendChild(btn);
      }
    }

    if (boardGrid) {
      boardGrid.innerHTML = "";
      for (const [key, b] of Object.entries(BOARD_THEMES)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "swatch" + (settings.board === key ? " active" : "");
        btn.setAttribute("aria-pressed", settings.board === key);
        btn.innerHTML = `<span class="swatch-preview board" style="background: conic-gradient(${b.light} 25%, ${b.dark} 0 50%, ${b.light} 0 75%, ${b.dark} 0) 0 0 / 50% 50%"></span><span>${b.name}</span>`;
        btn.addEventListener("click", () => {
          settings.board = key;
          saveSettings();
          applyAppearance();
          renderAppearance();
        });
        boardGrid.appendChild(btn);
      }
    }

    const theme = THEMES[settings.theme] || THEMES.azurite;
    const board = currentBoardColors();
    if (accentInput)
      accentInput.value =
        settings.customAccent || theme.vars["--accent-strong"];
    if (lightInput) lightInput.value = board.light;
    if (darkInput) darkInput.value = board.dark;
  };
  renderAppearance();

  accentInput?.addEventListener("input", () => {
    settings.customAccent = accentInput.value;
    saveSettings();
    applyAppearance();
  });
  const onBoardColor = () => {
    settings.board = "custom";
    settings.customLight = lightInput.value;
    settings.customDark = darkInput.value;
    saveSettings();
    applyAppearance();
  };
  lightInput?.addEventListener("input", onBoardColor);
  darkInput?.addEventListener("input", onBoardColor);
  lightInput?.addEventListener("change", renderAppearance);
  darkInput?.addEventListener("change", renderAppearance);

  document
    .getElementById("btn-reset-appearance")
    ?.addEventListener("click", () => {
      settings.theme = "azurite";
      settings.board = "teal";
      settings.customAccent = null;
      settings.customLight = null;
      settings.customDark = null;
      saveSettings();
      applyAppearance();
      renderAppearance();
    });

  // Profile sekmeleri
  const tabs = document.querySelectorAll(".profile-tab");
  const panes = document.querySelectorAll(".profile-pane");
  const showTab = (name) => {
    tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    panes.forEach((p) => (p.hidden = p.dataset.pane !== name));
    if (name === "puzzles") renderPuzzleChart(puzzleStats.ratingHistory); // görünür olunca gerçek genişliğe göre çiz
    try {
      localStorage.setItem("azurite-profile-tab", name);
    } catch {}
  };
  tabs.forEach((t) =>
    t.addEventListener("click", () => showTab(t.dataset.tab)),
  );
  let savedTab = "openings";
  try {
    savedTab = localStorage.getItem("azurite-profile-tab") || "openings";
  } catch {}
  showTab(
    [...tabs].some((t) => t.dataset.tab === savedTab) ? savedTab : "openings",
  );

  let chartResizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      const pane = document.querySelector('[data-pane="puzzles"]');
      if (pane && !pane.hidden && pane.offsetParent !== null) {
        renderPuzzleChart(puzzleStats.ratingHistory);
      }
    }, 150);
  });

  // Puzzle kayıt defteri kontrolleri
  document
    .getElementById("puzzle-log-filter")
    ?.addEventListener("change", (e) => {
      puzzleLogFilter = e.target.value;
      puzzleLogVisible = 20;
      renderPuzzleLog();
    });
  document.getElementById("puzzle-log-more")?.addEventListener("click", () => {
    puzzleLogVisible += 20;
    renderPuzzleLog();
  });

  document
    .getElementById("btn-export-puzzle-data")
    ?.addEventListener("click", () => {
      const data = {
        exportedAt: new Date().toISOString(),
        rating: puzzleRating,
        stats: puzzleStats,
        log: puzzleLog,
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "azurite-puzzle-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  resetBtn?.addEventListener("click", () => {
    if (
      !confirm(
        "Reset puzzle rating, history, statistics and the puzzle log? This cannot be undone.",
      )
    )
      return;
    puzzleLog = [];
    savePuzzleLog();

    puzzleRating = 1500;
    puzzleHistory = [];
    try {
      localStorage.setItem("azurite-puzzle-rating", puzzleRating);
      localStorage.setItem("azurite-puzzle-history", "[]");
    } catch {}
    puzzleStats = defaultPuzzleStats();
    savePuzzleStats();

    if (puzzleRatingEl) puzzleRatingEl.textContent = puzzleRating;
    renderPuzzleHistory();
    renderPuzzleProfile();
  });
}

initSettingsPanel();

function renderPuzzleHistory() {
  if (!puzzleHistoryGrid) return;
  puzzleHistoryGrid.innerHTML = "";

  puzzleHistory.forEach((item) => {
    const box = document.createElement("div");
    box.className =
      "puzzle-history-box " + (item.hint ? "hint" : item.won ? "win" : "loss");
    box.textContent = item.hint
      ? "X"
      : `${item.change > 0 ? "+" : ""}${item.change}`;
    puzzleHistoryGrid.appendChild(box);
  });
}

analyseBoardEl?.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || analyseDrag) return;

  const name = analyseSquareFromPoint(e.clientX, e.clientY);
  if (!name) return;
  e.preventDefault();

  if (
    analyseSelectedSquare &&
    analyseLegalMoves.some((move) => move.to === name)
  ) {
    const fromSq = analyseSelectedSquare;
    pickPromotion(analyseGame, fromSq, name).then((p) => {
      if (p) makeAnalyseMove(fromSq, name, p);
      else renderAnalyseBoard();
    });
    return;
  }

  const piece = analyseGame.get(name);
  if (piece && piece.color === analyseGame.turn()) {
    const wasSelected = analyseSelectedSquare === name;
    analyseSelectedSquare = name;
    analyseLegalMoves = analyseGame.moves({ square: name, verbose: true });
    renderAnalyseBoard();

    analyseDrag = {
      from: name,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      wasSelected,
      ghost: null,
      size: 0,
    };
    return;
  }

  clearAnalyseSelection();
  renderAnalyseBoard();
});

window.addEventListener("pointermove", (e) => {
  if (!analyseDrag) return;

  if (!analyseDrag.moved) {
    const distance = Math.hypot(
      e.clientX - analyseDrag.startX,
      e.clientY - analyseDrag.startY,
    );
    if (distance < ANALYSE_DRAG_THRESHOLD) return;
    startAnalyseDrag();
  }

  moveAnalyseGhost(e.clientX, e.clientY);
  updateAnalyseHover(analyseSquareFromPoint(e.clientX, e.clientY));
});

window.addEventListener("pointerup", (e) => endAnalyseDrag(e));
window.addEventListener("pointercancel", (e) => endAnalyseDrag(e, true));

drillActionEl?.addEventListener("click", () => {
  if (!drill) return;
  if (drill.phase === "mistake") retryDrill();
  else if (drill.phase === "complete") startDrill();
});

function renderDrillAlternatives() {
  const panel = document.getElementById("drill-alternatives");
  if (!panel) return;
  panel.innerHTML = "";

  if (!drill || !drill.hintShown || !drill.alternatives?.length) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  const title = document.createElement("h3");
  title.textContent = "Correct moves";
  panel.appendChild(title);

  drill.alternatives.forEach((edge, index) => {
    const item = document.createElement("div");
    item.className = "drill-alternative " + (index === 0 ? "main" : "other");
    item.textContent = `${index === 0 ? "Main move" : "Alternative"}: ${edge.san}`;
    panel.appendChild(item);
  });
}

function renderRepLibrary() {
  const container = document.getElementById("rep-library");
  const count = document.getElementById("rep-count");

  if (!container || !count) return;
  container.innerHTML = "";

  const repertoires = library.items;
  count.textContent = `${repertoires.length} Saved`;

  repertoires.forEach((rep) => {
    const card = document.createElement("div");
    card.className = "rep-card";

    card.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      if (library.active?.id === rep.id) return;

      endDrill();
      endEditor();
      library.setActive(rep.id);
      persist();

      if (library.active) orientation = library.active.color;
      setNotice("");
      update();
    });

    if (library.active?.id === rep.id) card.classList.add("active");
    if (drill?.rep.id === rep.id) card.classList.add("drilling");

    const title = document.createElement("h3");
    title.textContent = rep.name;
    const positionCount = document.createElement("p");
    positionCount.className = "rep-card-position-count";
    positionCount.textContent = `${rep.stats().positions} positions, as ${rep.color === "w" ? "White" : "Black"}`;

    const cardDrillButton = document.createElement("button");
    const isDrillingThisRep = drill?.rep.id === rep.id;
    cardDrillButton.textContent = isDrillingThisRep ? "Stop" : "Drill";
    cardDrillButton.className = "rep-card-drill";

    cardDrillButton.addEventListener("click", () => {
      if (drill?.rep.id === rep.id) {
        endDrill();
        drillGame.reset();
        repertoireGame.reset();
        repViewPly = null;
        repSelectedSquare = null;
        repLegalMoves = [];
        drillHintSquares = [];
        updateRepertoirePage(false);
        return;
      }

      endDrill();
      endEditor();
      library.setActive(rep.id);
      persist();
      orientation = rep.color;
      setNotice("");
      startDrill();
    });

    const editButton = document.createElement("button");
    const isEditingThisRep = editor?.rep.id === rep.id;
    editButton.textContent = isEditingThisRep ? "Done" : "Edit";
    editButton.addEventListener("click", () => {
      if (editor?.rep.id === rep.id) {
        finishEditor();
        return;
      }
      endDrill();
      endEditor();
      library.setActive(rep.id);
      persist();
      beginEditor(rep, false);
    });
    if (isEditingThisRep) card.classList.add("editing");

    const renameButton = document.createElement("button");
    renameButton.textContent = "Rename";
    renameButton.addEventListener("click", () => {
      const name = prompt("Rename repertoire", rep.name);
      if (name === null) return;
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) return;

      rep.name = trimmed;
      persist();
      update();
    });

    const deleteButton = document.createElement("button");
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => {
      if (!confirm(`Delete "${rep.name}"? This cannot be undone.`)) return;

      endDrill();
      if (editor?.rep.id === rep.id) editor = null;
      library.remove(rep.id);
      persist();
      setNotice("");
      update();
    });

    const actions = document.createElement("div");
    actions.className = "rep-card-actions";
    actions.append(cardDrillButton, editButton, renameButton, deleteButton);
    card.append(title, positionCount, actions);
    container.appendChild(card);
  });
}

document.getElementById("custom-upload-btn")?.addEventListener("click", () => {
  document.getElementById("pgn-upload")?.click();
});

const navLinks = document.querySelectorAll(".nav-link");
const brandLink = document.querySelector(".nav-brand");
const navIndicator = document.querySelector(".nav-indicator");

function updateNavIndicator() {
  if (!navIndicator) return;
  const active = document.querySelector(".nav-link.active");
  if (!active) {
    navIndicator.style.width = "0";
    navIndicator.style.opacity = "0";
    return;
  }
  // links inside a dropdown group: underline the group tab instead
  const grp = active.closest(".nav-group");
  const target =
    grp && getComputedStyle(grp).display !== "contents" ? grp : active;
  navIndicator.style.opacity = "1";
  navIndicator.style.left = `${target.offsetLeft}px`;
  navIndicator.style.width = `${target.offsetWidth}px`;
}

const pages = {
  home: document.querySelector("#home"),
  play: document.querySelector("#play"),
  analyse: document.querySelector("#analyse"),
  puzzles: document.querySelector("#puzzles"),
  openings: document.querySelector("#openings"),
  repertoire: document.querySelector("#repertoire"),
  review: document.querySelector("#review"),
  profile: document.querySelector("#profile"),
};

function showPage(pageName) {
  setHelpPage(pageName);
  const visiblePage =
    pageName === "bot" || pageName === "online" ? "play" : pageName;
  Object.entries(pages).forEach(([name, element]) => {
    if (element) element.hidden = name !== visiblePage;
  });

  if (pageName !== "online" && onlineOn()) online.leave();
  if (pageName === "bot") enterBotPage();
  else if (botPageOpen) leaveBotPage();
  if (pageName === "online") online?.enter();

  navLinks.forEach((link) => {
    link.classList.toggle(
      "active",
      link.getAttribute("href") === `#${pageName}`,
    );
  });

  document.querySelectorAll(".nav-group").forEach((g) => {
    g.classList.toggle("has-active", !!g.querySelector(".nav-link.active"));
  });
  updateNavIndicator();

  const isNormalPlay = pageName === "play" && !lesson && !trainMode;
  if (analysisPanel) analysisPanel.hidden = !isNormalPlay;

  if (isNormalPlay) {
    const currentView = syncView();
    requestEngineEvaluation(currentView.fen(), "play");
  }

  if (pageName === "analyse") {
    renderAnalyseBoard();
    requestEngineEvaluation(analyseGame.fen(), "analyse");
  }
  if (pageName === "repertoire") updateRepertoirePage();
  if (pageName === "profile") {
    renderProfileProgress();
    renderProfileHero();
  }
  if (pageName === "puzzles") initPuzzle();
  if (pageName === "home") renderHome();
  if (pageName === "review") renderStudyReview();
  window.scrollTo(0, 0);
}

// ---------- Home page ----------
function renderHome() {
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  let xp = 0;
  try {
    xp = Math.max(
      0,
      Number(JSON.parse(localStorage.getItem("azurite-xp"))) || 0,
    );
  } catch {}
  const level = Math.floor(Math.sqrt(xp / 100)) + 1;
  const base = 100 * (level - 1) ** 2;
  const next = 100 * level ** 2;
  set("home-level", level);
  set("home-xp-text", `${xp} / ${next} XP`);
  const fill = document.getElementById("home-xp-fill");
  if (fill)
    fill.style.width = `${Math.min(100, ((xp - base) / (next - base)) * 100)}%`;

  const s = dailySummary();
  set("home-streak", s.streak);
  set("home-goal", `Daily goal ${Math.min(s.today, 999)} / ${s.goal}`);
  set("home-rating", puzzleRating);
  set("home-rating-sub", s.today >= s.goal ? "Goal complete today" : "");
  renderHomeExtras();
  renderHomeReview();
  try {
    refreshLeaderboard();
  } catch {}
  try {
    renderStreakWarning(s, (p) => {
      showPage(p);
      history.replaceState(null, "", `#${p}`);
    });
  } catch (e) {
    console.warn("[polish] warn", e);
  }
}

document.querySelectorAll("[data-go]").forEach((el) =>
  el.addEventListener("click", () => {
    const page = el.dataset.go;
    showPage(page);
    history.replaceState(null, "", `#${page}`);
  }),
);

navLinks.forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const pageName = link.getAttribute("href").slice(1);
    showPage(pageName);
    history.replaceState(null, "", `#${pageName}`);
  });
});

brandLink?.addEventListener("click", (event) => {
  event.preventDefault();
  showPage("home");
  history.replaceState(null, "", "#home");
});

try {
  online = initOnline({
    game,
    Chess,
    openingOf: (san) => openingBook?.find(san, Chess) || null,
    statusEl,
    createPieceEl,
    getOrientation: () => orientation,
    setOrientation: (c) => {
      orientation = c;
    },
    getViewPly: () => viewPly,
    resetView: () => {
      viewPly = null;
    },
    clearSelection,
    update: (a) => update(a),
    playRemote: (from, to, promo) => playMove(from, to, promo, true, true),
    runPremove: (list) => playRunPremove(list),
    showPage: (p) => showPage(p),
    analyse: (pgn, orient, white, black, you) => {
      showPage("analyse");
      history.replaceState(null, "", "#analyse");
      loadAnalyseGame(pgn, orient, white, black, you);
    },
    review: (sanMoves) => reviewGame(sanMoves, ++reviewRunId, "", "", "", true),
  });
} catch (e) {
  console.warn("[online] init failed", e);
}

try {
  onLangChange(() => setTimeout(updateNavIndicator, 80));
  initNavGroups(updateNavIndicator);
} catch (e) {
  console.warn("[nav] init failed", e);
}

try {
  initPerfMode();
} catch (e) {
  console.warn("[perf] init failed", e);
}

try {
  initPolish();
  initMistakeNav({
    getClasses: () => analyseMoveClasses,
    getPly: () => analyseCurrentPly,
    goTo: (p) => goToAnalysePly(p),
  });
} catch (e) {
  console.warn("[polish] init failed", e);
}

try {
  initLeaderboard({
    getRating: () => puzzleRating,
    getSolved: () => puzzleStats?.solved || 0,
  });
} catch (e) {
  console.warn("[leaderboard] init failed", e);
}

try {
  initPopupClose();
} catch (e) {
  console.warn("[popup-x] init failed", e);
}

try {
  initHelp(() => ({ learning: !!lesson }));
} catch (e) {
  console.warn("[help] init failed", e);
}

try {
  initStudyReview({
    open: reviewOpen,
    go: (p) => {
      showPage(p);
      history.replaceState(null, "", `#${p}`);
    },
  });
} catch (e) {
  console.warn("[review] init failed", e);
}

try {
  initExtras({ daily: () => dailySummary(), rating: () => puzzleRating });
} catch (e) {
  console.warn("[extras] init failed", e);
}

// Landing page: open the page from the address (#play, #analyse ...) or Home.
{
  const start = location.hash.slice(1).split("/")[0];
  showPage(
    pages[start] || start === "bot" || start === "online" ? start : "home",
  );
}

document
  .getElementById("learn-variation-select")
  ?.addEventListener("change", selectLearnVariation);
["opening-search", "opening-color-filter", "opening-sort"].forEach((id) => {
  const el = document.getElementById(id);
  el?.addEventListener(id === "opening-search" ? "input" : "change", () =>
    renderOpenings(),
  );
});
document
  .getElementById("train-part-select")
  ?.addEventListener("change", (e) => {
    beginTrainRun(Number(e.target.value));
  });
document
  .getElementById("learn-next")
  ?.addEventListener("click", nextLessonMove);
document
  .getElementById("learn-back")
  ?.addEventListener("click", previousLessonMove);
document.getElementById("learn-exit")?.addEventListener("click", exitLearn);

document.getElementById("filter-all")?.addEventListener("click", () => {
  openingFilter = "all";
  document.getElementById("filter-all")?.classList.add("active");
  document.getElementById("filter-favorites")?.classList.remove("active");
  renderOpenings();
});

document.getElementById("filter-favorites")?.addEventListener("click", () => {
  openingFilter = "favorites";
  document.getElementById("filter-favorites")?.classList.add("active");
  document.getElementById("filter-all")?.classList.remove("active");
  renderOpenings();
});

// ---- "Learn next" / "Train next" in the line-complete popup
function nextVariationOf(current) {
  const list = lesson?.opening?.variations || [];
  const i = list.findIndex((v) => v.id === current?.id);
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
}

function updateLineCompleteButtons() {
  const learnBtn = document.getElementById("learn-complete-close");
  const trainBtn = document.getElementById("learn-complete-train");
  const mode = lesson?.overlayMode || "line";
  const titleEl = document.getElementById("learn-complete-title");
  if (mode === "learn-part" || mode === "train-part") {
    const k = lesson.overlayPart ?? 0;
    const parts = trainParts(lesson.variation.moves.length);
    if (learnBtn)
      learnBtn.textContent =
        mode === "learn-part" ? "Next part" : `Learn part ${k + 2}`;
    if (trainBtn)
      trainBtn.textContent =
        mode === "learn-part"
          ? `Train ${movesLabel(0, parts[k][1])}`
          : "Train again";
    return;
  }
  if (titleEl) titleEl.textContent = "Line Complete!";
  const hasNext = !!nextVariationOf(lesson?.variation);
  if (learnBtn) learnBtn.textContent = hasNext ? "Learn next" : "Learn again";
  if (trainBtn) trainBtn.textContent = "Train";
}

function leaveTrainState() {
  document.getElementById("learn-complete-overlay").hidden = true;
  hideTrainFixIntro();
  clearTimeout(learnCompleteTimer);
  clearTimeout(trainMistakeTimer);
  clearTimeout(trainOpponentTimer);
  trainMode = false;
  trainHintShown = false;
  trainHintSquares = [];
  trainMistakeCount = 0;
  trainCorrectMoves = 0;
  trainTotalMistakes = 0;
  trainPhase = "your-move";
}

function goToNextVariation(next, asTrain) {
  const select = document.getElementById("learn-variation-select");
  if (!select) return;
  select.value = next.id;
  // fresh variation: allow its learn/train progress and XP to be recorded again
  lesson.learnSessionRecorded = false;
  lesson.trainXpAwarded = false;
  lesson.sessionRecorded = false;
  lesson.trainSessionRecorded = false;
  // selectLearnVariation() starts a train run when trainMode is on, a plain
  // learn session when it is off.
  if (asTrain) {
    trainMode = true;
    lesson.mode = "train";
  } else {
    leaveTrainState();
    lesson.mode = "learn";
  }
  selectLearnVariation();
}

document
  .getElementById("learn-complete-close")
  ?.addEventListener("click", () => {
    const mode = lesson?.overlayMode || "line";
    if (mode === "learn-part") {
      document.getElementById("learn-complete-overlay").hidden = true;
      lesson.partGate = null;
      const nm = lesson.variation.moves[lesson.index];
      learnHintMove = nm ? { from: nm.from, to: nm.to } : null;
      update(false);
      return;
    }
    if (mode === "train-part") {
      const parts = trainParts(lesson.variation.moves.length);
      resumeLearnAt(parts[lesson.overlayPart][1]);
      return;
    }
    const next = nextVariationOf(lesson?.variation);
    if (next) return goToNextVariation(next, false);

    // last variation: start it again in learn mode
    leaveTrainState();
    game.reset();
    viewPly = null;
    if (lesson) lesson.index = 0;
    clearSelection();
    update();
  });

document
  .getElementById("learn-complete-train")
  ?.addEventListener("click", () => {
    const mode = lesson?.overlayMode || "line";
    if (mode === "learn-part" || mode === "train-part")
      return beginTrainRun(lesson.overlayPart, true);
    startCurrentLearnTrain();
  });

const hintButton = document.getElementById("train-hint");

const menuToggle = document.getElementById("menu-toggle");
const navLinksContainer = document.querySelector(".nav-links");

if (menuToggle && navLinksContainer) {
  menuToggle.addEventListener("click", (e) => {
    e.stopPropagation();
    navLinksContainer.classList.toggle("open");
  });

  navLinksContainer.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      navLinksContainer.classList.remove("open");
    });
  });

  window.addEventListener("click", (e) => {
    if (
      !menuToggle.contains(e.target) &&
      !navLinksContainer.contains(e.target)
    ) {
      navLinksContainer.classList.remove("open");
    }
  });
}

document.getElementById("btn-back-to-board")?.addEventListener("click", () => {
  document.getElementById("analyse-board")?.scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
});

document.getElementById("analyse-nav-first")?.addEventListener("click", () => {
  goToAnalysePly(0);
});
document.getElementById("analyse-nav-prev")?.addEventListener("click", () => {
  if (analyseCurrentPly > 0) goToAnalysePly(analyseCurrentPly - 1);
});
document.getElementById("analyse-nav-next")?.addEventListener("click", () => {
  if (analyseCurrentPly < analyseHistory.length)
    goToAnalysePly(analyseCurrentPly + 1);
});
document.getElementById("analyse-nav-last")?.addEventListener("click", () => {
  goToAnalysePly(analyseHistory.length);
});

if (hintButton) {
  hintButton.addEventListener("click", () => {
    if (!trainMode || trainPhase !== "your-move") return;

    trainHintShown = !trainHintShown;
    if (trainHintShown) {
      const move = lesson?.variation?.moves[lesson.index];
      if (!move) {
        trainHintShown = false;
        return;
      }
      trainHintSquares =
        trainMistakeCount <= 1 ? [move.from] : [move.from, move.to];
    } else {
      trainHintSquares = [];
    }

    hintButton.classList.toggle("active", trainHintShown);
    update(false);
  });
}

async function initCuratedOpenings() {
  try {
    const response = await fetch("assets/openings/index.json");
    if (!response.ok) {
      throw new Error("Could not load opening index.");
    }

    const files = await response.json();
    openingLibrary = await Promise.all(
      files.map((file) => loadOpening(file.replace(".json", ""), Chess)),
    );

    curatedOpening = openingLibrary[0] || null;
    renderOpenings();
    try {
      renderProfileProgress();
    } catch {}
  } catch (error) {
    console.error("Could not load openings:", error);
  }
}

let bgmAudio = null;

function initBackgroundMusic() {
  if (bgmAudio) return;

  // Müzik dosyanın yolu (örneğin assets/audio/bgm.mp3)
  bgmAudio = new Audio("./assets/audio/bgm.mp3");
  bgmAudio.loop = true; // Müzik bitince baştan başlasın

  updateBgmVolume();

  // Tarayıcı kısıtlamalarını aşmak için ilk kullanıcı etkileşiminde (tık/tuş) başlat
  const startBgm = () => {
    if (bgmAudio && bgmAudio.paused && !settings.muted) {
      bgmAudio.play().catch((error) => {
        console.warn("Background music could not play automatically:", error);
      });
    }
    window.removeEventListener("pointerdown", startBgm);
    window.removeEventListener("keydown", startBgm);
  };

  window.addEventListener("pointerdown", startBgm);
  window.addEventListener("keydown", startBgm);
}

export function updateBgmVolume() {
  if (!bgmAudio) return;
  bgmAudio.muted = settings.muted;
  // Arka plan müziği efekt seslerinden biraz daha kısık (örn: %30) olsun
  bgmAudio.volume = 0.3 * effectiveVolume();
}

initStockfish();
initCuratedOpenings();
// initBackgroundMusic();
update();

// Telefonda hamle şeritleri yatay: aktif hamleyi görünür tut (tüm .moves listeleri için)
{
  const keepActiveVisible = (list) => {
    if (!window.matchMedia("(max-width: 649px)").matches) return;
    const active = list.querySelector(".move.active");
    if (!active || list.scrollWidth <= list.clientWidth) return;
    const target = active.offsetLeft - list.offsetLeft - list.clientWidth + 110;
    list.scrollLeft = Math.max(0, target);
  };
  document.querySelectorAll("ol.moves").forEach((list) => {
    new MutationObserver(() => keepActiveVisible(list)).observe(list, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  });
}

// Analizi iptal et düğmesi
document
  .getElementById("analyse-cancel-review")
  ?.addEventListener("click", () => {
    cancelReview();
    const report = document.getElementById("analyse-game-report");
    if (report) report.hidden = true;
    const list =
      document.getElementById("analyse-games-list") ||
      document.querySelector(".analyse-games-container");
    if (list) list.style.display = "";
    if (analyseGamesStatusEl)
      analyseGamesStatusEl.textContent = "Analysis cancelled.";
  });

// ---------- Değerlendirme grafiği ----------

function renderEvalGraph() {
  const svg = document.getElementById("analyse-eval-graph");
  const wrap = svg?.closest(".analyse-graph-wrap");
  if (!svg || !wrap) return;

  const series = analyseEvalSeries;
  if (!series || series.length < 2) {
    wrap.hidden = true;
    svg.innerHTML = "";
    return;
  }
  wrap.hidden = false;

  const n = series.length - 1;
  const xAt = (i) => (i / n) * GRAPH_W;
  const yAt = (win) => GRAPH_H * (1 - win / 100);

  let area = `M0,${GRAPH_H}`;
  series.forEach((w, i) => {
    area += ` L${xAt(i).toFixed(2)},${yAt(w).toFixed(2)}`;
  });
  area += ` L${GRAPH_W},${GRAPH_H} Z`;

  let line = "";
  series.forEach((w, i) => {
    line += `${i === 0 ? "M" : " L"}${xAt(i).toFixed(2)},${yAt(w).toFixed(2)}`;
  });

  // Önemli hamleler: brilliant ve blunder noktaları
  let dots = "";
  analyseGraphClasses.forEach((cls, ply) => {
    if (ply === 0 || (cls !== "brilliant" && cls !== "blunder")) return;
    const cx = xAt(ply).toFixed(2);
    const cy = yAt(series[ply]).toFixed(2);
    dots += `<circle class="graph-dot graph-dot-${cls}" cx="${cx}" cy="${cy}" r="2.6" vector-effect="non-scaling-stroke"/>`;
  });

  svg.setAttribute("viewBox", `0 0 ${GRAPH_W} ${GRAPH_H}`);
  svg.innerHTML =
    `<rect class="graph-bg" x="0" y="0" width="${GRAPH_W}" height="${GRAPH_H}"/>` +
    `<path class="graph-area" d="${area}"/>` +
    `<line class="graph-mid" x1="0" y1="${GRAPH_H / 2}" x2="${GRAPH_W}" y2="${GRAPH_H / 2}" vector-effect="non-scaling-stroke"/>` +
    `<path class="graph-line" d="${line}" vector-effect="non-scaling-stroke"/>` +
    dots +
    `<line id="analyse-graph-marker" class="graph-marker" x1="0" y1="0" x2="0" y2="${GRAPH_H}" vector-effect="non-scaling-stroke"/>`;
  updateEvalGraphMarker();
}

function updateEvalGraphMarker() {
  const marker = document.getElementById("analyse-graph-marker");
  if (!marker || !analyseEvalSeries) return;
  const n = analyseEvalSeries.length - 1;
  const ply = Math.min(analyseCurrentPly, n);
  const x = (ply / n) * GRAPH_W;
  marker.setAttribute("x1", x);
  marker.setAttribute("x2", x);
  marker.style.opacity = analyseMainLine ? "0.25" : "1";
}

function graphPlyFromEvent(e) {
  const svg = document.getElementById("analyse-eval-graph");
  const rect = svg.getBoundingClientRect();
  const n = analyseEvalSeries.length - 1;
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  return Math.round(ratio * n);
}

{
  const svg = document.getElementById("analyse-eval-graph");
  let dragging = false;
  const go = (e) => {
    if (!analyseEvalSeries) return;
    if (analyseMainLine) {
      // Varyantta gezerken ana hatta dön
      const { history, classes } = analyseMainLine;
      analyseHistory = history;
      analyseMoveClasses = classes;
      analyseMainLine = null;
      updateVariationBar();
    }
    const ply = Math.min(graphPlyFromEvent(e), analyseHistory.length);
    if (ply !== analyseCurrentPly) goToAnalysePly(ply, false);
  };
  svg?.addEventListener("pointerdown", (e) => {
    dragging = true;
    svg.setPointerCapture?.(e.pointerId);
    go(e);
  });
  svg?.addEventListener("pointermove", (e) => dragging && go(e));
  svg?.addEventListener("pointerup", () => (dragging = false));
  svg?.addEventListener("pointercancel", () => (dragging = false));
}

// ---------- PGN dışa aktarma ----------
function buildAnalysePgn() {
  const chess = new Chess();
  for (const san of analyseHistory) {
    try {
      chess.move(san);
    } catch {
      break;
    }
  }
  const d = new Date();
  const pad = (v) => String(v).padStart(2, "0");
  chess.setHeader("Event", "Chexel Analysis");
  chess.setHeader("Site", "Chexel");
  chess.setHeader(
    "Date",
    `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`,
  );
  chess.setHeader("White", analysePgnMeta.white || "?");
  chess.setHeader("Black", analysePgnMeta.black || "?");
  return chess.pgn();
}

document
  .getElementById("analyse-btn-copy-pgn")
  ?.addEventListener("click", async (e) => {
    if (!analyseHistory.length) return;
    const btn = e.currentTarget;
    const pgn = buildAnalysePgn();
    try {
      await navigator.clipboard.writeText(pgn);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = pgn;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const old = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = old), 1200);
  });

document
  .getElementById("analyse-btn-download-pgn")
  ?.addEventListener("click", () => {
    if (!analyseHistory.length) return;
    const blob = new Blob([buildAnalysePgn()], {
      type: "application/x-chess-pgn",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Ccexel-${new Date().toISOString().slice(0, 10)}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

// ---------- Günlük hedef ve seri ----------
function renderDaily() {
  const s = dailySummary();
  const percent = Math.min(100, Math.round((s.today / s.goal) * 100));
  const done = s.today >= s.goal;
  if (done) track("daily", { streak: s.streak });
  try {
    checkStreakMilestone(s);
  } catch (e) {
    console.warn("[polish] milestone", e);
  }

  const setT = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  setT("daily-text", `${Math.min(s.today, 999)} / ${s.goal}`);
  setT("daily-streak", s.streak);
  setT("daily-best", s.best);
  setT("puzzle-daily-text", `${s.today} / ${s.goal}`);
  setT("puzzle-daily-streak", s.streak);
  document
    .querySelector(".daily-card")
    ?.classList.toggle("has-streak", s.streak > 0);
  document
    .querySelector(".puzzle-daily-chip")
    ?.classList.toggle("has-streak", s.streak > 0);

  for (const id of ["daily-bar-fill", "puzzle-daily-bar-fill"]) {
    const el = document.getElementById(id);
    if (el) {
      el.style.width = `${percent}%`;
      el.classList.toggle("done", done);
    }
  }

  const week = document.getElementById("daily-week");
  if (week) {
    week.innerHTML = "";
    for (const day of s.week) {
      const cell = document.createElement("div");
      cell.className =
        "daily-day" + (day.met ? " met" : "") + (day.isToday ? " today" : "");
      cell.title = `${day.key}: ${day.count} puzzle${day.count === 1 ? "" : "s"}`;
      cell.innerHTML = `<span>${day.label}</span><i></i>`;
      week.appendChild(cell);
    }
  }
}

{
  const goalSel = document.getElementById("setting-daily-goal");
  if (goalSel) {
    goalSel.value = String(getGoal());
    goalSel.addEventListener("change", () => {
      setGoal(Number(goalSel.value));
      renderDaily();
    });
  }
  renderDaily();
}

// ---------- Yedek alma / içe aktarma ----------
{
  const note = document.getElementById("backup-note");
  const say = (text, isError = false) => {
    if (!note) return;
    note.textContent = text;
    note.classList.toggle("error", isError);
  };

  document
    .getElementById("btn-export-backup")
    ?.addEventListener("click", () => {
      const count = downloadBackup();
      say(`Backup saved (${count} items).`);
    });

  const fileInput = document.getElementById("input-import-backup");
  document
    .getElementById("btn-import-backup")
    ?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (
      !confirm(
        "Importing a backup overwrites the matching data on this device (settings, puzzle stats, repertoire, progress). Continue?",
      )
    )
      return;
    try {
      const count = await restoreBackup(file);
      say(`Imported ${count} items. Reloading...`);
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      say(err.message || "Import failed.", true);
    }
  });
}

// ---------- Aralıklı tekrar özeti ----------
function renderSrsSummary() {
  const el = document.getElementById("srs-summary");
  if (!el) return;
  let rep = null;
  try {
    rep = library.active; // modül yüklenirken henüz tanımlı olmayabilir
  } catch {
    return;
  }
  if (!rep || !settings.smartReview) {
    el.hidden = true;
    return;
  }
  const s = srsSummary(rep.id);
  el.hidden = false;
  el.innerHTML = s.tracked
    ? `<span>Due for review <b>${s.due}</b></span><span>Practiced <b>${s.tracked}</b></span><span>Mastered <b>${s.mastered}</b></span>`
    : `<span>Smart review: train this repertoire to start tracking your weak spots.</span>`;
}
renderSrsSummary();
document.getElementById("btn-reset-srs")?.addEventListener("click", () => {
  if (!confirm("Reset spaced-repetition progress for all repertoires?")) return;
  resetSrs();
  renderSrsSummary();
});
document
  .getElementById("btn-drill")
  ?.addEventListener("click", renderSrsSummary);

// ---------- PWA: service worker + yükleme düğmesi ----------
if (
  "serviceWorker" in navigator &&
  ["https:", "http:"].includes(location.protocol)
) {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    // Development: never keep a service worker or its cache, so Live Server always
    // shows the newest files. (Test offline/PWA behaviour on the deployed site.)
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()));
    if (window.caches)
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
  } else {
    const hadController = !!navigator.serviceWorker.controller;
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((err) => {
        console.warn("Service worker registration failed:", err);
      });
    });
    // A new version took over: tell the player (a reload gets the new files)
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) return; // first install, nothing was replaced
      toast({
        title: "Chexel updated",
        text: "Reload the page to get the latest version.",
        kind: "badge",
        icon: "↻",
      });
    });
  }
}

{
  let installPrompt = null;
  const row = document.getElementById("install-row");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    if (row) row.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    if (row) row.hidden = true;
  });
  document
    .getElementById("btn-install-app")
    ?.addEventListener("click", async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      if (row) row.hidden = true;
    });
}

// ---------- Tahtalarda ok çizme ----------
initArrows(boardEl, {
  getOrientation: () => orientation,
  getKey: () => `${game.fen()}|${viewPly}`,
});
initArrows(analyseBoardEl, {
  getOrientation: () => analyseOrientation,
  getKey: () => `${analyseGame.fen()}|${analyseCurrentPly}`,
});
initArrows(puzzleBoardEl, {
  getOrientation: () => puzzleOrientation,
  getKey: () => `${puzzleGame.fen()}|${puzzleViewPly}`,
});
initArrows(repBoardEl, {
  getOrientation: () => repOrientation,
  getKey: () => `${(drill ? drillGame : repertoireGame).fen()}|${repViewPly}`,
});

// ---------- Sağ üstte sabit 4 kutu (1, 3, 5, 7) - Play & Analyse ----------
document
  .querySelectorAll(".analysis-arrow-controls, .top-right-arrow-widget")
  .forEach((el) => el.remove());

const ANALYSIS_ARROWS_KEY = "azurite-analysis-arrows";
const ANALYSIS_ARROW_COUNTS = [1, 3, 5, 7];

const analysisArrowState = (() => {
  const saved = readJson(ANALYSIS_ARROWS_KEY, {});
  return {
    active: saved.active !== false,
    count: ANALYSIS_ARROW_COUNTS.includes(Number(saved.count))
      ? Number(saved.count)
      : 7,
  };
})();

let playArrowsSvg = null;
let analyseArrowsSvg = null;

function ensureAnalysisArrowSvg(targetBoardEl, currentSvg) {
  if (!targetBoardEl) return null;
  if (!currentSvg) {
    currentSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    currentSvg.setAttribute("class", "board-arrows engine-best-arrows");
    currentSvg.setAttribute("viewBox", "0 0 8 8");
    currentSvg.setAttribute("aria-hidden", "true");
    currentSvg.style.zIndex = "5";
  }
  if (currentSvg.parentNode !== targetBoardEl) {
    targetBoardEl.appendChild(currentSvg);
  }
  return currentSvg;
}

function squareToArrowCenter(sq, boardOrientation) {
  const fileIdx = "abcdefgh".indexOf(sq[0]);
  const rankIdx = Number(sq[1]) - 1;
  const whiteBottom = boardOrientation === "w";
  return {
    x: (whiteBottom ? fileIdx : 7 - fileIdx) + 0.5,
    y: (whiteBottom ? 7 - rankIdx : rankIdx) + 0.5,
  };
}

function createEngineArrowEl(fromSq, toSq, boardOrientation, opacity) {
  const ns = "http://www.w3.org/2000/svg";
  const p1 = squareToArrowCenter(fromSq, boardOrientation);
  const p2 = squareToArrowCenter(toSq, boardOrientation);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const headLen = 0.42;
  const headHalfWidth = 0.26;
  const tipX = p2.x - ux * 0.08;
  const tipY = p2.y - uy * 0.08;
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;
  const stroke = "var(--arrow-color, var(--accent-strong))";

  const g = document.createElementNS(ns, "g");
  g.setAttribute("opacity", opacity.toFixed(2));

  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", p1.x + ux * 0.2);
  line.setAttribute("y1", p1.y + uy * 0.2);
  line.setAttribute("x2", baseX + ux * 0.02);
  line.setAttribute("y2", baseY + uy * 0.02);
  line.setAttribute("stroke", stroke);
  line.setAttribute("stroke-width", "0.17");

  const head = document.createElementNS(ns, "polygon");
  head.setAttribute(
    "points",
    `${tipX},${tipY} ${baseX - uy * headHalfWidth},${baseY + ux * headHalfWidth} ${baseX + uy * headHalfWidth},${baseY - ux * headHalfWidth}`,
  );
  head.setAttribute("fill", stroke);

  g.append(line, head);
  return g;
}

function getEngineArrowOpacity(rankIndex, total) {
  return total <= 1 ? 1 : 1 - (rankIndex / total) * 0.8;
}

function renderPanelArrowsForBoard({
  boardElement,
  svgRefSetter,
  getSvg,
  boardOrientation,
  targetFen,
  enabledContext,
}) {
  const svg = ensureAnalysisArrowSvg(boardElement, getSvg());
  svgRefSetter(svg);
  if (!svg) return;
  svg.replaceChildren();

  if (!analysisArrowState.active || !enabledContext || !targetFen) return;

  const lines = [1, 2, 3, 4, 5, 6, 7]
    .map((rank) => analysisLinesByRank.get(rank))
    .filter((entry) => entry && entry.fen === targetFen && entry.pv?.[0])
    .slice(0, analysisArrowState.count);

  for (let i = lines.length - 1; i >= 0; i--) {
    const uci = lines[i].pv[0];
    if (uci.length < 4) continue;
    svg.appendChild(
      createEngineArrowEl(
        uci.slice(0, 2),
        uci.slice(2, 4),
        boardOrientation,
        getEngineArrowOpacity(i, lines.length),
      ),
    );
  }
}

function syncAnalysisArrows() {
  const playActive =
    !document.querySelector("#play")?.hidden &&
    !lesson &&
    !trainMode &&
    !botPageOpen;
  renderPanelArrowsForBoard({
    boardElement: boardEl,
    svgRefSetter: (s) => (playArrowsSvg = s),
    getSvg: () => playArrowsSvg,
    boardOrientation: orientation,
    targetFen: view?.fen?.(),
    enabledContext: playActive && requestedEvaluationTarget === "play",
  });

  const analyseActive = !document.querySelector("#analyse")?.hidden;
  renderPanelArrowsForBoard({
    boardElement: analyseBoardEl,
    svgRefSetter: (s) => (analyseArrowsSvg = s),
    getSvg: () => analyseArrowsSvg,
    boardOrientation: analyseOrientation,
    targetFen: analyseGame?.fen?.(),
    enabledContext: analyseActive && requestedEvaluationTarget === "analyse",
  });
}

function getAnalyseSectionContainer() {
  if (!analyseAnalysisLinesEl) return null;
  let cur = analyseAnalysisLinesEl.parentElement;
  while (cur && cur !== document.body) {
    if (cur.querySelector("h2, h3, h4, .analysis-title")) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return analyseAnalysisLinesEl.parentElement;
}

function findAnalysisHeadingRow(panelEl) {
  if (!panelEl) return null;
  const existing = panelEl.querySelector(".analysis-header-row");
  if (existing) return existing;

  const heading = panelEl.querySelector("h2, h3, h4, .analysis-title");
  const row = document.createElement("div");
  row.className = "analysis-header-row";

  if (heading && heading.parentNode) {
    heading.parentNode.insertBefore(row, heading);
    row.appendChild(heading);
  } else {
    panelEl.prepend(row);
  }
  return row;
}

function ensureArrowBoxesInPanel(panelEl) {
  const row = findAnalysisHeadingRow(panelEl);
  if (!row) return null;

  let strip = row.querySelector(".analysis-arrow-strip");
  if (strip) return strip;

  strip = document.createElement("div");
  strip.className = "analysis-arrow-strip";

  for (const n of ANALYSIS_ARROW_COUNTS) {
    const box = document.createElement("button");
    box.type = "button";
    box.className = "analysis-arrow-box";
    box.dataset.count = String(n);
    box.textContent = String(n);

    box.addEventListener("click", () => {
      if (analysisArrowState.active && analysisArrowState.count === n) {
        analysisArrowState.active = false;
      } else {
        analysisArrowState.count = n;
        analysisArrowState.active = true;
      }
      writeJson(ANALYSIS_ARROWS_KEY, analysisArrowState);
      syncArrowBoxesUI();
      syncAnalysisArrows();
    });

    strip.appendChild(box);
  }

  row.appendChild(strip);
  return strip;
}

function syncArrowBoxesUI() {
  document
    .querySelectorAll(".analysis-arrow-controls, .top-right-arrow-widget")
    .forEach((el) => el.remove());

  const playPanel = document.getElementById("analysis-panel");
  const analysePanel = getAnalyseSectionContainer();

  [playPanel, analysePanel].filter(Boolean).forEach((panel) => {
    const strip = ensureArrowBoxesInPanel(panel);
    if (!strip) return;
    strip.querySelectorAll(".analysis-arrow-box").forEach((box) => {
      const boxCount = Number(box.dataset.count);
      const isSelected =
        analysisArrowState.active && boxCount === analysisArrowState.count;
      box.classList.toggle("is-active", isSelected);
      box.setAttribute("aria-pressed", String(isSelected));
    });
  });
}

if (boardEl) {
  new MutationObserver(() => {
    if (playArrowsSvg && playArrowsSvg.parentNode !== boardEl) {
      ensureAnalysisArrowSvg(boardEl, playArrowsSvg);
      syncAnalysisArrows();
    }
  }).observe(boardEl, { childList: true });
}

if (analyseBoardEl) {
  new MutationObserver(() => {
    if (analyseArrowsSvg && analyseArrowsSvg.parentNode !== analyseBoardEl) {
      ensureAnalysisArrowSvg(analyseBoardEl, analyseArrowsSvg);
      syncAnalysisArrows();
    }
  }).observe(analyseBoardEl, { childList: true });
}

// Analyse bölümüne geçildiğinde veya rapor açıldığında kutuların hazır olmasını sağla
document
  .querySelectorAll('a[href="#analyse"], [data-go="analyse"]')
  .forEach((el) => {
    el.addEventListener("click", () => {
      requestAnimationFrame(() => {
        syncArrowBoxesUI();
        syncAnalysisArrows();
      });
    });
  });

syncArrowBoxesUI();
syncAnalysisArrows();
