import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { classifyReply, isAutoReply } from "../lib/classify";

type Case = { text: string; intent: string; plus_ones?: number; opt_out?: boolean; dietary?: Record<string, number>; auto?: boolean };
const cases: Case[] = JSON.parse(fs.readFileSync(path.join(__dirname, "replies.eval.json"), "utf8"));
const useLlm = process.env.EVAL_LLM === "1" && !!process.env.GEMINI_API_KEY;

describe(`reply eval (${cases.length} cases, ${useLlm ? "Gemini + guards" : "rules fallback + guards"})`, () => {
  it("has at least 40 cases", () => expect(cases.length).toBeGreaterThanOrEqual(40));
  it("0 false yes, ≥ 90% fully correct", async () => {
    let correct = 0;
    const falseYes: string[] = [];
    const misses: string[] = [];
    for (const c of cases) {
      if (c.auto) {
        const ok = isAutoReply(c.text);
        if (ok) correct++; else misses.push(`AUTO not detected: ${c.text}`);
        continue;
      }
      const r = await classifyReply(c.text, { useLlm });
      if (r.intent === "yes" && c.intent !== "yes") falseYes.push(c.text);
      const diet = Object.fromEntries(r.dietary.map((d) => [d.category, d.count]));
      const ok = r.intent === c.intent
        && (c.plus_ones === undefined || r.plus_ones === c.plus_ones)
        && (c.opt_out === undefined || r.opt_out === c.opt_out)
        && (c.dietary === undefined || JSON.stringify(Object.entries(diet).sort()) === JSON.stringify(Object.entries(c.dietary).sort()));
      if (ok) correct++;
      else misses.push(`${JSON.stringify(c.text)} → ${r.intent} +${r.plus_ones} ${JSON.stringify(diet)} opt_out=${r.opt_out}`);
    }
    const score = correct / cases.length;
    console.log(`eval: ${correct}/${cases.length} = ${(score * 100).toFixed(1)}%  false yes: ${falseYes.length}`);
    if (misses.length) console.log("misses:\n  " + misses.join("\n  "));
    expect(falseYes).toEqual([]);
    expect(score).toBeGreaterThanOrEqual(0.9);
  });
});
