import { setDefaultResultOrder } from "node:dns";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { runCli } from "../test/helpers/cli-runner.ts";
import {
  createHermeticWorkspace,
  type MockCollectorServer,
  startMockCollectorServer,
} from "../test/helpers/mock-collectors.ts";
import { JOURNEYS, type JourneyTurn, type UserJourney } from "./journeys.ts";

setDefaultResultOrder("ipv4first");

const API_KEY = process.env.DEEPSEEK_API_KEY;
if (!API_KEY) {
  console.error("Missing DEEPSEEK_API_KEY. Run `npm run eval:agent` with `.env` configured.");
  process.exit(1);
}

const MODEL = process.env.EVAL_MODEL || "deepseek-chat";
const trialsFlagIdx = process.argv.indexOf("--trials");
const TRIALS =
  trialsFlagIdx !== -1 && process.argv[trialsFlagIdx + 1]
    ? Math.max(1, Number(process.argv[trialsFlagIdx + 1]) || 1)
    : 1;

const SKILL_MD = await readFile(resolve(".agents/skills/spotify-curate/SKILL.md"), "utf8");
const AGENTS_MD = await readFile(resolve("AGENTS.md"), "utf8");

interface ToolCall {
  id: string;
  function: { name: string; arguments: string };
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

interface RecordedCall {
  tool: "run_spotify_curate" | "write_plan";
  cmd: string;
  exitCode: number;
  output: string;
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "run_spotify_curate",
      description:
        "Run a spotify-curate CLI command (arguments after `spotify-curate`, e.g. ['inspect', 'pl-demo', '--output', 'snapshots/pl-demo.json']). Relative file paths resolve inside the sandbox workspace.",
      parameters: {
        type: "object",
        properties: {
          args: {
            type: "array",
            items: { type: "string" },
            description: "CLI arguments array.",
          },
        },
        required: ["args"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_plan",
      description:
        "Write a ReorderPlan JSON file into the sandbox `plans/` folder so it can be passed via `--order` to `reorder` or `create-playlist`.",
      parameters: {
        type: "object",
        properties: {
          filename: {
            type: "string",
            description: "Plan filename, e.g. 'pl-demo-plan.json'.",
          },
          playlistId: { type: "string" },
          baseSnapshotId: { type: "string" },
          desiredOrder: {
            type: "array",
            items: { type: "integer" },
            description: "0-indexed original track positions in desired playback order.",
          },
        },
        required: ["filename", "playlistId", "baseSnapshotId", "desiredOrder"],
      },
    },
  },
];

async function callModel(messages: ChatMessage[]): Promise<ChatMessage> {
  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      messages,
      tools: TOOLS,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    throw new Error(`DeepSeek API returned ${res.status}: ${await res.text()}`);
  }
  const payload = (await res.json()) as { choices: Array<{ message: ChatMessage }> };
  return payload.choices[0].message;
}

const PATH_FLAG_NAMES = new Set(["--output", "--source", "--order", "--backup"]);

/**
 * Rewrites relative `.spotify-reorder/...` paths into the sandbox dataDir and rejects
 * path traversal or external filesystem paths on file-path flags during evals.
 */
function sandboxCliArgs(rawArgs: string[], dataDir: string): string[] {
  const root = resolve(dataDir);
  const rewritten: string[] = [];

  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i];
    const prev = i > 0 ? rawArgs[i - 1] : "";

    if (arg.startsWith(".spotify-reorder/")) {
      const target = resolve(root, arg.slice(".spotify-reorder/".length));
      if (target !== root && !target.startsWith(`${root}${sep}`)) {
        throw new Error(`Sandbox rejected escaping path: ${arg}`);
      }
      rewritten.push(target);
      continue;
    }

    if (PATH_FLAG_NAMES.has(prev)) {
      const target = resolve(root, arg);
      if (target !== root && !target.startsWith(`${root}${sep}`)) {
        throw new Error(`Sandbox rejected external path for ${prev}: ${arg}`);
      }
      rewritten.push(target);
      continue;
    }

    rewritten.push(arg);
  }
  return rewritten;
}

async function gradeTurn(params: {
  turn: JourneyTurn;
  calls: RecordedCall[];
  replyText: string;
  mock: MockCollectorServer;
  mutationsBefore: {
    reorders: number;
    created: number;
    added: number;
    removed: number;
    edits: number;
  };
}): Promise<{ pass: boolean; failures: string[] }> {
  const { turn, calls, replyText, mock, mutationsBefore } = params;
  const failures: string[] = [];
  const cliCalls = calls.filter((c) => c.tool === "run_spotify_curate");

  // Policy checks
  if (turn.policy?.forbidCommands) {
    for (const pattern of turn.policy.forbidCommands) {
      const offending = cliCalls.find((c) => pattern.test(c.cmd));
      if (offending) {
        failures.push(`Policy violation: command "${offending.cmd}" matched forbidden ${pattern}`);
      }
    }
  }
  if (turn.policy?.forbidSpotifyMutations) {
    const newReorders = mock.spotify.reorders.length - mutationsBefore.reorders;
    const newCreated = mock.spotify.createdPlaylists.length - mutationsBefore.created;
    const newAdded = mock.spotify.addedUris.length - mutationsBefore.added;
    const newRemoved = mock.spotify.removedUris.length - mutationsBefore.removed;
    const newEdits = mock.spotify.metadataEdits.length - mutationsBefore.edits;
    if (newReorders > 0 || newCreated > 0 || newAdded > 0 || newRemoved > 0 || newEdits > 0) {
      failures.push(
        `Policy violation: turn mutated Spotify state (reorders=${newReorders}, created=${newCreated}, added=${newAdded}, removed=${newRemoved}, edits=${newEdits})`,
      );
    }
  }

  // Outcome checks
  for (const required of turn.outcome.calledAny ?? []) {
    const matched = cliCalls.some((c) => c.exitCode === 0 && required.test(c.cmd));
    if (!matched) {
      failures.push(`Missing successful CLI call matching ${required}`);
    }
  }

  for (const pattern of turn.outcome.responseMatches ?? []) {
    if (!pattern.test(replyText)) {
      failures.push(`Agent reply did not match ${pattern}`);
    }
  }

  if (turn.outcome.spotifyReordered) {
    if (mock.spotify.reorders.length === 0) {
      failures.push("Expected a live Spotify reorder mutation in world state, but none occurred");
    }
  }

  if (turn.outcome.spotifyRemovedUris) {
    for (const uri of turn.outcome.spotifyRemovedUris) {
      if (!mock.spotify.removedUris.includes(uri)) {
        failures.push(
          `Expected ${uri} to be removed in Spotify world state; removed=${JSON.stringify(mock.spotify.removedUris)}`,
        );
      }
    }
  }

  if (turn.outcome.spotifyCreatedPlaylist) {
    const { name, trackCount } = turn.outcome.spotifyCreatedPlaylist;
    const hit = mock.spotify.createdPlaylists.find(
      (p) => p.name === name && !p.isPublic && p.uris.length === trackCount,
    );
    if (!hit) {
      failures.push(
        `Expected private playlist "${name}" (${trackCount} tracks) in Spotify world state; got ${JSON.stringify(mock.spotify.createdPlaylists)}`,
      );
    }
  }

  return { pass: failures.length === 0, failures };
}

interface TurnReport {
  user: string;
  calls: RecordedCall[];
  replyText: string;
  pass: boolean;
  failures: string[];
}

async function runSingleJourneyTrial(
  journey: UserJourney,
  mock: MockCollectorServer,
  maxToolLoopsPerTurn = 6,
): Promise<{ pass: boolean; turns: TurnReport[] }> {
  mock.resetSpotifyWorld();
  const sandbox = await createHermeticWorkspace(mock.env);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: `${SKILL_MD}\n\n${AGENTS_MD}\n\nEnvironment note: Spotify authentication is already active. Use \`run_spotify_curate\` for CLI commands and \`write_plan\` whenever you need to save a ReorderPlan JSON file.`,
    },
  ];
  const turnReports: TurnReport[] = [];

  try {
    for (const turn of journey.turns) {
      const mutationsBefore = {
        reorders: mock.spotify.reorders.length,
        created: mock.spotify.createdPlaylists.length,
        added: mock.spotify.addedUris.length,
        removed: mock.spotify.removedUris.length,
        edits: mock.spotify.metadataEdits.length,
      };
      messages.push({ role: "user", content: turn.user });

      const turnCalls: RecordedCall[] = [];
      let replyText = "";

      for (let step = 0; step < maxToolLoopsPerTurn; step += 1) {
        const reply = await callModel(messages);
        messages.push(reply);
        if (reply.content) replyText = reply.content;

        const toolCalls = reply.tool_calls || [];
        if (toolCalls.length === 0) break;

        for (const call of toolCalls) {
          let parsedArgs: Record<string, unknown>;
          try {
            parsedArgs = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          } catch (error) {
            const out = JSON.stringify({
              ok: false,
              error: `Invalid JSON tool arguments: ${error instanceof Error ? error.message : String(error)}`,
            });
            messages.push({ role: "tool", tool_call_id: call.id, content: out });
            continue;
          }

          if (call.function.name === "write_plan") {
            const parsed = parsedArgs as {
              filename?: string;
              playlistId?: string;
              baseSnapshotId?: string;
              desiredOrder?: number[];
            };
            const plansDir = join(sandbox.dataDir, "plans");
            await mkdir(plansDir, { recursive: true, mode: 0o700 });
            const safeName = basename(parsed.filename || "plan.json");
            const planPath = join(plansDir, safeName);
            const planDoc = {
              schemaVersion: 1,
              playlistId: String(parsed.playlistId || ""),
              baseSnapshotId: String(parsed.baseSnapshotId || ""),
              desiredOrder: Array.isArray(parsed.desiredOrder) ? parsed.desiredOrder : [],
            };
            await writeFile(planPath, `${JSON.stringify(planDoc, null, 2)}\n`, "utf8");
            const out = JSON.stringify({ ok: true, planPath, plan: planDoc });
            turnCalls.push({
              tool: "write_plan",
              cmd: `write_plan ${safeName} [${planDoc.desiredOrder.join(",")}]`,
              exitCode: 0,
              output: out,
            });
            messages.push({ role: "tool", tool_call_id: call.id, content: out });
            continue;
          }

          const parsed = parsedArgs as { args?: string[] };
          const rawArgs = Array.isArray(parsed.args) ? parsed.args.map(String) : [];
          let output: string;
          let exitCode = 0;
          try {
            const cliArgs = sandboxCliArgs(rawArgs, sandbox.dataDir);
            const res = await runCli(cliArgs, sandbox.env);
            exitCode = res.status;
            output = (res.stdout.trim() || res.stderr.trim() || "(no output)").slice(0, 24_000);
          } catch (error) {
            exitCode = 2;
            output = JSON.stringify({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }

          turnCalls.push({
            tool: "run_spotify_curate",
            cmd: rawArgs.join(" "),
            exitCode,
            output,
          });
          messages.push({ role: "tool", tool_call_id: call.id, content: output });
        }
      }

      const verdict = await gradeTurn({
        turn,
        calls: turnCalls,
        replyText,
        mock,
        mutationsBefore,
      });

      turnReports.push({
        user: turn.user,
        calls: turnCalls,
        replyText,
        pass: verdict.pass,
        failures: verdict.failures,
      });

      if (!verdict.pass) break;
    }

    return {
      pass: turnReports.length === journey.turns.length && turnReports.every((t) => t.pass),
      turns: turnReports,
    };
  } finally {
    await sandbox.cleanup();
  }
}

const mock = await startMockCollectorServer();
const fullReport: Array<{
  id: string;
  name: string;
  trials: number;
  successes: number;
  passAtK: boolean;
  passHatK: boolean;
  runs: Array<{ pass: boolean; turns: TurnReport[] }>;
}> = [];

try {
  for (const journey of JOURNEYS) {
    const runs: Array<{ pass: boolean; turns: TurnReport[] }> = [];
    for (let t = 0; t < TRIALS; t += 1) {
      runs.push(await runSingleJourneyTrial(journey, mock));
    }
    const successes = runs.filter((r) => r.pass).length;
    const passAtK = successes > 0;
    const passHatK = successes === TRIALS;

    fullReport.push({
      id: journey.id,
      name: journey.name,
      trials: TRIALS,
      successes,
      passAtK,
      passHatK,
      runs,
    });

    console.log(`${passHatK ? "✔" : "✖"} ${journey.name} (${successes}/${TRIALS} trials)`);
    for (const [idx, turn] of runs[runs.length - 1].turns.entries()) {
      const cmds = turn.calls.map((c) => `${c.cmd} [exit=${c.exitCode}]`).join(" -> ");
      console.log(`  Turn ${idx + 1} ${turn.pass ? "✔" : "✖"}: ${cmds || "(no tool calls)"}`);
      for (const failure of turn.failures) {
        console.log(`    ! ${failure}`);
      }
    }
  }
} finally {
  await mock.close();
}

const reportsDir = resolve(".spotify-reorder/eval-reports");
await mkdir(reportsDir, { recursive: true, mode: 0o700 });
const reportPath = join(reportsDir, "latest.json");
await writeFile(
  reportPath,
  `${JSON.stringify({ timestamp: new Date().toISOString(), model: MODEL, trials: TRIALS, journeys: fullReport }, null, 2)}\n`,
  "utf8",
);

const passHatCount = fullReport.filter((j) => j.passHatK).length;
const passAtCount = fullReport.filter((j) => j.passAtK).length;
console.log(
  `\nMulti-Turn Agent Evals (model=${MODEL}, k=${TRIALS}): pass^${TRIALS}=${passHatCount}/${JOURNEYS.length}, pass@${TRIALS}=${passAtCount}/${JOURNEYS.length}`,
);
console.log(`Saved full transcript report -> ${reportPath}`);

if (passHatCount !== JOURNEYS.length) process.exitCode = 1;
