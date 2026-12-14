import type { EffectBlock, MG30FullConfig } from "$lib/mg30/types/mg30";

/**
 * Tone safety rules for MG-30 patches.
 *
 * These are heuristics, not physics: the pedal's internal gain mapping is not
 * documented, so the thresholds below are starting values meant to be tuned by
 * ear. The point is to catch the two things that are almost never intended —
 * output-stage overload and un-gated noise — while leaving deliberate dirt
 * (fuzz, drive, compressor clipping) alone.
 */

export type ToneCharacter = "clean" | "driven" | "lofi";
export type SafetyMode = "repair" | "warn" | "off";

export interface SafetyIssue {
  code: string;
  severity: "repair" | "warn";
  block: EffectBlock;
  message: string;
}

export interface SafetyChange {
  block: EffectBlock;
  param: string;
  from: number;
  to: number;
}

export interface SafetyReport {
  character: ToneCharacter;
  issues: SafetyIssue[];
  changes: SafetyChange[];
  scoreBefore: number;
  scoreAfter: number;
}

/** Fallback when safety runs before any settings are loaded. */
export const DEFAULT_SAFETY_MODE: SafetyMode = "repair";
export const DEFAULT_CHARACTER = "auto" as const;
export type CharacterChoice = ToneCharacter | "auto";

const LO_FI_KEYWORDS = [
  "lo-fi",
  "lofi",
  "lo fi",
  "crackle",
  "crackly",
  "broken",
  "blown",
  "bitcrush",
  "industrial",
  "shoegaze",
  "noise",
  "glitch",
  "destroyed",
  "sputter",
];

const DRIVEN_KEYWORDS = [
  "fuzz",
  "distortion",
  "distorted",
  "overdrive",
  "metal",
  "rock",
  "punk",
  "grunge",
  "hardcore",
  "djent",
  "sludge",
  "doom",
  "stoner",
  "thrash",
  "lead",
  "high gain",
  "heavy",
];

/** EFX models whose whole purpose is dirtying the signal. */
const DRIVE_MODELS = new Set([
  "distortionPlus",
  "distOne",
  "tScream",
  "bluesDrv",
  "morningDrv",
  "eatDist",
  "redDirt",
  "muffFuzz",
  "redFuzz",
  "nobPdr",
  "turboOd",
  "fullOdHp",
  "horsemanOd",
  "rivBlueflog",
  "katana",
  "stSinger",
]);

const CLEAN_AMPS = new Set(["jazzClean", "bassmate", "twinRvb", "deluxeRvb", "princeton"]);

/** Budgets for the output stage; tune these by ear. */
const STACK_BUDGET = 160;
const IR_HEADROOM_DB = 6;

function num(config: MG30FullConfig, block: EffectBlock, param: string): number | null {
  const parameters = block === "ir" ? config.ir?.cabinetParameter : config[block]?.parameter;
  const value = (parameters as Record<string, unknown> | undefined)?.[param];
  return typeof value === "number" ? value : null;
}

function hasModel(config: MG30FullConfig, block: EffectBlock): boolean {
  if (block === "ir") return Boolean(config.ir?.cabinetName);
  return Boolean(config[block]?.name);
}

function isBypassed(config: MG30FullConfig, block: EffectBlock): boolean {
  return config[block]?.bypass === true;
}

/** Character from the request text, with the patch itself as a second signal. */
export function detectCharacter(
  requestText: string,
  config: MG30FullConfig,
  choice: CharacterChoice = "auto",
): ToneCharacter {
  if (choice !== "auto") return choice;

  const text = requestText.toLowerCase();
  if (LO_FI_KEYWORDS.some((word) => text.includes(word))) return "lofi";

  const ampModel = config.amp?.name ?? "";
  const ampGain = num(config, "amp", "gain") ?? 0;
  const efxModel = config.efx?.name ?? "";
  const compressorClipping = num(config, "compressor", "clipping") ?? 0;

  if (
    DRIVE_MODELS.has(efxModel) ||
    compressorClipping > 0 ||
    (ampModel && !CLEAN_AMPS.has(ampModel) && ampGain > 55) ||
    DRIVEN_KEYWORDS.some((word) => text.includes(word))
  ) {
    return "driven";
  }

  return "clean";
}

function clone(config: MG30FullConfig): MG30FullConfig {
  // JSON round-trip: patches may arrive as Svelte proxies.
  return JSON.parse(JSON.stringify(config)) as MG30FullConfig;
}

function writeParam(
  config: MG30FullConfig,
  block: EffectBlock,
  param: string,
  value: number,
): void {
  if (block === "ir") {
    config.ir = config.ir ?? {};
    config.ir.cabinetParameter = { ...(config.ir.cabinetParameter ?? {}), [param]: value };
    return;
  }
  const blockConfig = config[block] ?? {};
  blockConfig.parameter = { ...(blockConfig.parameter ?? {}), [param]: value };
  config[block] = blockConfig;
}

/** Output-stage load: amp master + level, cab dB, and any compressor makeup. */
function outputStack(config: MG30FullConfig): {
  total: number;
  ampLevel: number | null;
  master: number | null;
  irDb: number;
  compressorLevel: number | null;
} {
  const master = num(config, "amp", "master");
  const level = num(config, "amp", "level");
  const irDb = num(config, "ir", "levelIr") ?? 0;
  const compressorLevel = num(config, "compressor", "level") ?? num(config, "compressor", "gain");

  const total =
    (master ?? 0) + (level ?? 0) + irDb * IR_HEADROOM_DB + (compressorLevel ?? 0) * 0.25;

  return { total, ampLevel: level, master, irDb, compressorLevel };
}

interface RuleResult {
  issues: SafetyIssue[];
  changes: SafetyChange[];
}

function checkOutputStack(config: MG30FullConfig, character: ToneCharacter): RuleResult {
  const issues: SafetyIssue[] = [];
  const changes: SafetyChange[] = [];
  if (!hasModel(config, "amp") || isBypassed(config, "amp")) return { issues, changes };

  const stack = outputStack(config);
  if (stack.total <= STACK_BUDGET) return { issues, changes };

  const severity = character === "lofi" ? "warn" : "repair";
  issues.push({
    code: "output-stack",
    severity,
    block: "amp",
    message: `Output stage overload: amp master ${stack.master ?? 0} + level ${stack.ampLevel ?? 0} + cab ${stack.irDb >= 0 ? "+" : ""}${stack.irDb} dB leaves no headroom.`,
  });

  if (severity === "warn") return { issues, changes };

  let excess = stack.total - STACK_BUDGET;

  if (stack.ampLevel !== null && stack.ampLevel > 40) {
    const to = Math.max(40, Math.round(stack.ampLevel - excess));
    if (to !== stack.ampLevel) {
      writeParam(config, "amp", "level", to);
      changes.push({ block: "amp", param: "level", from: stack.ampLevel, to });
      excess -= stack.ampLevel - to;
    }
  }

  if (excess > 0 && stack.irDb > -3) {
    const reduction = excess / IR_HEADROOM_DB;
    const to = Math.max(-3, Math.round((stack.irDb - reduction) * 10) / 10);
    if (to !== stack.irDb) {
      writeParam(config, "ir", "levelIr", to);
      changes.push({ block: "ir", param: "levelIr", from: stack.irDb, to });
    }
  }

  return { issues, changes };
}

function checkNoiseGate(config: MG30FullConfig): RuleResult {
  const issues: SafetyIssue[] = [];
  const changes: SafetyChange[] = [];

  const ampGain = num(config, "amp", "gain") ?? 0;
  if (!hasModel(config, "amp") || ampGain <= 60) return { issues, changes };

  const gatePresent = hasModel(config, "noiseGate") || config.noiseGate?.name === "noiseGate";
  const sens = num(config, "noiseGate", "sens");

  if (!gatePresent || isBypassed(config, "noiseGate")) {
    issues.push({
      code: "gate-missing",
      severity: "repair",
      block: "noiseGate",
      message: `High gain amp (gain ${ampGain}) with no usable noise gate: hiss between notes.`,
    });
    if (!gatePresent) {
      config.noiseGate = { name: "noiseGate", parameter: { sens: 45, decay: 20 } };
      changes.push(
        { block: "noiseGate", param: "sens", from: 0, to: 45 },
        { block: "noiseGate", param: "decay", from: 0, to: 20 },
      );
    } else {
      config.noiseGate = { ...config.noiseGate, bypass: false };
    }
    return { issues, changes };
  }

  if (sens !== null && sens < 40) {
    issues.push({
      code: "gate-too-open",
      severity: "repair",
      block: "noiseGate",
      message: `Noise gate sensitivity ${sens} is below the noise floor of a ${ampGain}-gain patch.`,
    });
    writeParam(config, "noiseGate", "sens", 40);
    changes.push({ block: "noiseGate", param: "sens", from: sens, to: 40 });
  }

  return { issues, changes };
}

function checkDelay(config: MG30FullConfig): RuleResult {
  const issues: SafetyIssue[] = [];
  const changes: SafetyChange[] = [];
  if (!hasModel(config, "delay") || isBypassed(config, "delay")) return { issues, changes };

  for (const param of ["feedback", "repeat"] as const) {
    const value = num(config, "delay", param);
    if (value === null || value <= 45) continue;

    issues.push({
      code: "delay-runaway",
      severity: "repair",
      block: "delay",
      message: `Delay ${param} ${value} will run away; repeats pile up instead of decaying.`,
    });
    writeParam(config, "delay", param, 45);
    changes.push({ block: "delay", param, from: value, to: 45 });
  }

  return { issues, changes };
}

function checkReverb(config: MG30FullConfig, character: ToneCharacter): RuleResult {
  const issues: SafetyIssue[] = [];
  const changes: SafetyChange[] = [];

  const decay = num(config, "reverb", "decay");
  const level = num(config, "reverb", "level");
  if (decay === null || level === null) return { issues, changes };
  if (decay <= 70 || level <= 50) return { issues, changes };

  const severity = character === "lofi" ? "warn" : "repair";
  issues.push({
    code: "reverb-wash",
    severity,
    block: "reverb",
    message: `Reverb level ${level} on a ${decay} decay washes out articulation.`,
  });

  if (severity === "repair") {
    writeParam(config, "reverb", "level", 50);
    changes.push({ block: "reverb", param: "level", from: level, to: 50 });
  }

  return { issues, changes };
}

function checkLevelWarnings(config: MG30FullConfig, character: ToneCharacter): RuleResult {
  const issues: SafetyIssue[] = [];
  const irDb = num(config, "ir", "levelIr");

  if (irDb !== null && irDb > 6) {
    issues.push({
      code: "cab-level-hot",
      severity: "warn",
      block: "ir",
      message: `Cabinet level +${irDb} dB is very hot; check output loudness.`,
    });
  }

  const gain = num(config, "amp", "gain") ?? 0;
  const bass = num(config, "amp", "bass") ?? 0;
  if (gain > 60 && bass > 80) {
    issues.push({
      code: "bass-on-gain",
      severity: "warn",
      block: "amp",
      message: `Bass ${bass} on a ${gain}-gain amp tends to mud up and eat headroom.`,
    });
  }

  const clipping = num(config, "compressor", "clipping") ?? 0;
  if (clipping > 0 && character === "clean") {
    issues.push({
      code: "comp-clipping-clean",
      severity: "warn",
      block: "compressor",
      message: `Compressor clipping ${clipping} in a clean patch will add grit.`,
    });
  }

  return { issues, changes: [] };
}

function scoreFor(issues: SafetyIssue[]): number {
  const repairs = issues.filter((issue) => issue.severity === "repair").length;
  const warnings = issues.filter((issue) => issue.severity === "warn").length;
  return Math.max(0, 100 - repairs * 12 - warnings * 4);
}

/**
 * Analyses a patch and, in `repair` mode, returns a fixed copy. `warn` reports
 * without touching values; `off` returns nothing at all.
 */
export function applySafety(
  config: MG30FullConfig,
  options: {
    requestText?: string;
    character?: CharacterChoice;
    mode?: SafetyMode;
  } = {},
): { config: MG30FullConfig; report: SafetyReport } {
  const mode = options.mode ?? DEFAULT_SAFETY_MODE;
  const character = detectCharacter(options.requestText ?? "", config, options.character ?? "auto");

  if (mode === "off") {
    return {
      config,
      report: { character, issues: [], changes: [], scoreBefore: 100, scoreAfter: 100 },
    };
  }

  const analysis = analyzePreset(config, { character });
  if (mode === "warn") {
    const withWarn = analysis.issues.map((issue) => ({
      ...issue,
      severity: "warn" as const,
    }));
    return {
      config,
      report: {
        character,
        issues: withWarn,
        changes: [],
        scoreBefore: scoreFor(withWarn),
        scoreAfter: scoreFor(withWarn),
      },
    };
  }

  const next = clone(config);
  const changes: SafetyChange[] = [];
  const issues: SafetyIssue[] = [...analysis.issues];

  for (const rule of [checkNoiseGate(next), checkOutputStack(next, character), checkDelay(next)]) {
    changes.push(...rule.changes);
  }
  const reverb = checkReverb(next, character);
  issues.push(...reverb.issues);
  changes.push(...reverb.changes);

  // Warnings are reported on the repaired patch: repairs may have removed them.
  const warnings = checkLevelWarnings(next, character).issues;
  const known = new Set(issues.map((issue) => issue.code));
  const extraWarnings = warnings.filter((issue) => !known.has(issue.code));

  return {
    config: next,
    report: {
      character,
      issues: [...issues, ...extraWarnings],
      changes,
      scoreBefore: scoreFor(issues),
      scoreAfter: scoreFor(warnings),
    },
  };
}

/** Read-only analysis: what the editor and imports report. */
export function analyzePreset(
  config: MG30FullConfig,
  options: { character?: CharacterChoice; requestText?: string } = {},
): SafetyReport {
  const character = detectCharacter(options.requestText ?? "", config, options.character ?? "auto");
  const probe = clone(config);
  const issues: SafetyIssue[] = [
    ...checkOutputStack(probe, character).issues,
    ...checkNoiseGate(probe).issues,
    ...checkDelay(probe).issues,
    ...checkReverb(probe, character).issues,
    ...checkLevelWarnings(probe, character).issues,
  ];

  return {
    character,
    issues,
    changes: [],
    scoreBefore: scoreFor(issues),
    scoreAfter: scoreFor(issues),
  };
}

/** One-line summary for notices, e.g. "amp level 96→80, gate sens 18→45". */
export function describeChanges(changes: SafetyChange[]): string {
  return changes
    .map((change) => `${change.block}.${change.param} ${change.from}→${change.to}`)
    .join(", ");
}
