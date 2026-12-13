import { describe, expect, it } from "vitest";
import {
  normalizeTextForSpeech,
  splitIntoSpeechChunks,
} from "./ttsNormalizer";

describe("normalizeTextForSpeech", () => {
  it("expands equipment identifiers", () => {
    expect(normalizeTextForSpeech("PV-1024"))
      .toBe("P V one zero two four");

    expect(normalizeTextForSpeech("BESS-07"))
      .toBe("B E S S zero seven");
  });

  it("preserves leading zeros in alarm codes", () => {
    expect(normalizeTextForSpeech("alarm 039"))
      .toBe("alarm zero three nine");
  });

  it("expands decimal energy values", () => {
    expect(normalizeTextForSpeech("125.4 kWh"))
      .toBe("one hundred twenty-five point four kilowatt-hours");
  });

  it("preserves negative signs", () => {
    expect(normalizeTextForSpeech("-2.5 kW"))
      .toBe("minus two point five kilowatts");

    expect(normalizeTextForSpeech("Voltage is -320 V DC"))
      .toBe("Voltage is minus three hundred twenty volts D C");

    expect(normalizeTextForSpeech("Power is 2.5 kW"))
      .toBe("Power is two point five kilowatts");
  });

  it("expands percentages and domain acronyms", () => {
    expect(normalizeTextForSpeech("SOC 85%"))
      .toBe("state of charge eighty-five percent");
  });

  it("expands currency", () => {
    expect(normalizeTextForSpeech("INR 12,500"))
      .toBe("twelve thousand five hundred rupees");
  });

  it("preserves negation", () => {
    expect(normalizeTextForSpeech("Do not restart"))
      .toBe("Do not restart");
  });

  it("handles empty input", () => {
    expect(normalizeTextForSpeech("")).toBe("");
    expect(normalizeTextForSpeech("   ")).toBe("");
  });
});

describe("splitIntoSpeechChunks", () => {
  it("splits sentences into separate chunks", () => {
    expect(
      splitIntoSpeechChunks("System ready. Check inverter. Do not restart."),
    ).toEqual([
      "System ready.",
      "Check inverter.",
      "Do not restart.",
    ]);
  });

  it("handles empty input", () => {
    expect(splitIntoSpeechChunks("")).toEqual([]);
  });
});