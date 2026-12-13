export type AgentRole = "user" | "agent";

export type ScenarioId =
  | "solar_generation"
  | "inverter_alarm"
  | "battery_grid";

export interface AgentMessage {
  id: string;
  role: AgentRole;
  text: string;
  timestampMs: number;
  scenario?: ScenarioId | "fallback";
}

export interface AgentSendOptions {
  sessionId: string;
  history: readonly AgentMessage[];
}

export interface AgentResponse {
  text: string;
  scenario: ScenarioId | "fallback";
  turnIndex: number;
}

export interface AgentAdapter {
  sendMessage(
    userText: string,
    options: AgentSendOptions,
  ): Promise<AgentResponse>;
}

const SCENARIO_RESPONSES: Record<
  ScenarioId,
  { turn1: string; turn2: string }
> = {
  solar_generation: {
    turn1:
      "PV-1024 recorded 125.4 kWh today against an expected 140 kWh. The 14.6 kWh difference is present in the summary, but the cause of the lower output cannot be confirmed without inspecting irradiance and string telemetry.",
    turn2:
      "For PV-1024 at 125.4 kWh versus 140 kWh expected, no fault or equipment failure has been verified in this local session. Do not schedule a part replacement or isolate strings until site irradiance and inverter logs are checked.",
  },
  inverter_alarm: {
    turn1:
      "Inverter 3 is reporting alarm 039 and is under a safety hold. Do not restart Inverter 3 or clear alarm 039 until an authorized technician completes an on-site safety inspection.",
    turn2:
      "The safety hold for Inverter 3 alarm 039 remains active. Detailed fault diagnostics are not available in this session, so do not bypass interlocks or attempt a remote restart.",
  },
  battery_grid: {
    turn1:
      "BESS-07 reports 85% SOC and -2.5 kW at the meter. Because the meter sign convention is unconfirmed, it is uncertain whether -2.5 kW represents charging or discharging.",
    turn2:
      "With BESS-07 at 85% SOC and -2.5 kW, do not change charge or discharge setpoints or assume power flow direction until the site meter sign convention is verified.",
  },
};

const FALLBACK_RESPONSE =
  "I cannot verify live telemetry or operational actions for that request in this local session. Supported offline scenarios cover PV-1024 solar generation, Inverter 3 alarm 039, and BESS-07 battery state of charge.";

function matchExplicitScenario(normalized: string): ScenarioId | null {
  if (
    /\bpv[\s-]?1024\b/.test(normalized) ||
    /\b125\.4\b/.test(normalized) ||
    /\b140\s*kwh\b/.test(normalized) ||
    /\bsolar\b/.test(normalized) ||
    /\bgeneration\b/.test(normalized) ||
    /\byield\b/.test(normalized)
  ) {
    return "solar_generation";
  }

  if (
    /\binverter[\s-]?(3|three)\b/.test(normalized) ||
    /\balarm[\s-]?(0?39|zero three nine)\b/.test(normalized) ||
    /\bsafety hold\b/.test(normalized) ||
    /\brestart\b/.test(normalized) ||
    /\balarm\b/.test(normalized) ||
    /\binverter\b/.test(normalized)
  ) {
    return "inverter_alarm";
  }

  if (
    /\bbess[\s-]?(0?7|zero seven)\b/.test(normalized) ||
    /\bbess\b/.test(normalized) ||
    /\bbattery\b/.test(normalized) ||
    /\bsoc\b/.test(normalized) ||
    /\bstate of charge\b/.test(normalized) ||
    /\bsign convention\b/.test(normalized) ||
    /\b85\s*(%|percent)\b/.test(normalized) ||
    /-?\b2\.5\s*kw\b/.test(normalized)
  ) {
    return "battery_grid";
  }

  return null;
}

function isFollowUpMessage(normalized: string): boolean {
  return (
    /^(why|how come|what next|and then|continue|go on|more|explain|clarify)\b/.test(
      normalized,
    ) ||
    /\b(it|its|that|this|they|them|those|next|more|detail|details|explain|clarify|safe|restart|check|mean|confirm|still|should i|can i|what should|do next)\b/.test(
      normalized,
    )
  );
}

function getLastScenarioFromHistory(
  history: readonly AgentMessage[],
): ScenarioId | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const scenario = history[i].scenario;
    if (scenario && scenario !== "fallback") {
      return scenario;
    }
  }
  return null;
}

function countScenarioAgentTurns(
  history: readonly AgentMessage[],
  scenario: ScenarioId,
): number {
  let count = 0;
  for (const msg of history) {
    if (msg.role === "agent" && msg.scenario === scenario) {
      count++;
    }
  }
  return count;
}

/**
 * Local deterministic mock agent adapter for offline SolYield Voice sessions.
 * Performs no network requests and never invents unverified telemetry or actions.
 */
export class MockAgentAdapter implements AgentAdapter {
  private readonly sessionHistories = new Map<string, AgentMessage[]>();

  async sendMessage(
    userText: string,
    options: AgentSendOptions,
  ): Promise<AgentResponse> {
    const trimmed = userText.trim();
    if (!trimmed) {
      throw new Error("Cannot send an empty transcript to the agent.");
    }

    const effectiveHistory =
      options.history.length > 0
        ? options.history
        : (this.sessionHistories.get(options.sessionId) ?? []);

    const normalized = trimmed.toLowerCase();
    let scenario = matchExplicitScenario(normalized);

    if (!scenario && isFollowUpMessage(normalized)) {
      scenario = getLastScenarioFromHistory(effectiveHistory);
    }

    if (!scenario) {
      const fallbackTurnIndex = effectiveHistory.filter(
        (m) => m.role === "agent",
      ).length + 1;

      this.recordTurn(options.sessionId, trimmed, FALLBACK_RESPONSE, "fallback");

      return {
        text: FALLBACK_RESPONSE,
        scenario: "fallback",
        turnIndex: fallbackTurnIndex,
      };
    }

    const priorTurnsForScenario = countScenarioAgentTurns(
      effectiveHistory,
      scenario,
    );
    const turnIndex = priorTurnsForScenario + 1;
    const responseText =
      priorTurnsForScenario >= 1
        ? SCENARIO_RESPONSES[scenario].turn2
        : SCENARIO_RESPONSES[scenario].turn1;

    this.recordTurn(options.sessionId, trimmed, responseText, scenario);

    return {
      text: responseText,
      scenario,
      turnIndex,
    };
  }

  private recordTurn(
    sessionId: string,
    userText: string,
    agentText: string,
    scenario: ScenarioId | "fallback",
  ): void {
    const existing = this.sessionHistories.get(sessionId) ?? [];
    const now = Date.now();
    existing.push(
      {
        id: `${sessionId}-u-${existing.length + 1}`,
        role: "user",
        text: userText,
        timestampMs: now,
        scenario,
      },
      {
        id: `${sessionId}-a-${existing.length + 2}`,
        role: "agent",
        text: agentText,
        timestampMs: now,
        scenario,
      },
    );
    this.sessionHistories.set(sessionId, existing);
  }
}
