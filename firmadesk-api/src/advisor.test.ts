import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildContext,
  DISCLAIMER,
  firstToken,
  MODEL_ID,
  refusalFor,
  remainingToday,
  roundToThousand,
  roundToTen,
  textFromModel,
  systemPrompt,
  usageDay,
  USER_COMPANY_CAP,
} from "./advisor.ts";

test("rounds thousands away from zero at the midpoint", () => {
  assert.equal(roundToThousand(12_500), 13_000);
  assert.equal(roundToThousand(12_499), 12_000);
  assert.equal(roundToThousand(-12_500), -13_000);
  assert.equal(roundToThousand(0), 0);
  assert.equal(roundToThousand(999), 1_000);
  assert.equal(roundToTen(1_234), 1_230);
  assert.equal(roundToTen(-15), -20);
});

test("remaining today is the tightest of the three caps", () => {
  assert.equal(remainingToday(0, 0, 0), 15);
  assert.equal(remainingToday(14, 0, 0), 1);
  assert.equal(remainingToday(0, 29, 0), 1);
  assert.equal(remainingToday(0, 0, 49), 1);
  assert.equal(remainingToday(10, 20, 40), 5);
  assert.equal(remainingToday(15, 0, 0), 0);
  assert.equal(remainingToday(0, 30, 0), 0);
  assert.equal(remainingToday(0, 0, 50), 0);
  assert.equal(USER_COMPANY_CAP, 15);
});

test("Budapest usage day changes at local midnight", () => {
  assert.equal(usageDay(new Date("2026-12-04T22:30:00Z")), "2026-12-04");
  assert.equal(usageDay(new Date("2026-12-04T23:30:00Z")), "2026-12-05");
});

test("context uses first tokens, caps tasks, and hides money from workers", () => {
  const tasks = Array.from({ length: 31 }, (_, index) => ({
    title: `T${index}`,
    status: "todo" as const,
    assigneeName: index === 0 ? null : "Nagy Dóra",
    dueDate: index === 30 ? null : `2026-01-${String(index + 1).padStart(2, "0")}`,
  }));
  const worker = buildContext({
    role: "worker",
    companyName: "Műhely",
    members: [
      { displayName: "Kiss Noel", role: "owner" },
      { displayName: "Tóth Anna", role: "worker" },
    ],
    tasks,
    money: { cash: 12_500, thisIncome: 12_500, thisExpense: 499, thisNet: 12_001, lastNet: -12_500 },
  });
  assert.equal("money" in worker, false);
  assert.equal(JSON.stringify(worker).includes("12500"), false);
  assert.equal(JSON.stringify(worker).includes("@"), false);
  assert.equal(JSON.stringify(worker).includes("email"), false);
  assert.deepEqual(worker.members, [
    { first_name: "Kiss", role: "owner" },
    { first_name: "Tóth", role: "worker" },
  ]);
  const open = worker.open_tasks as { title: string; assignee: string; due_date: string | null }[];
  assert.equal(open.length, 30);
  assert.equal(open[0]?.title, "T0");
  assert.equal(open[0]?.assignee, "unassigned");
  assert.equal(open[1]?.assignee, "Nagy");
  assert.equal(open.some((task) => task.due_date === null), false);

  const owner = buildContext({
    role: "owner",
    companyName: "Műhely",
    members: [{ displayName: "Kiss Noel", role: "owner" }],
    tasks: [{ title: "Kész", status: "done", assigneeName: "Kiss Noel", dueDate: "2026-01-01" }],
    money: { cash: 12_500, thisIncome: 12_499, thisExpense: 1_000, thisNet: 11_499, lastNet: -12_500 },
  });
  assert.deepEqual(owner.money, {
    cash_position: 12_500,
    this_month_income: 12_500,
    this_month_expense: 1_000,
    this_month_net: 11_500,
    last_month_net: -12_500,
  });
  assert.deepEqual(owner.open_tasks, []);
  assert.equal(firstToken("  Egyedül  "), "Egyedül");
});

test("system prompt refuses tax, legal, and investment advice", () => {
  for (const language of ["hu", "en"] as const) {
    const prompt = systemPrompt(language);
    assert.match(prompt, /tax|adó/i);
    assert.match(prompt, /legal|jogi/i);
    assert.match(prompt, /investment|befektet/i);
    assert.match(prompt, /invent|találj ki/i);
    assert.equal(prompt.includes(MODEL_ID), false);
  }
  assert.match(DISCLAIMER.hu, /Nem ad adó-, jogi vagy befektetési tanácsot/);
  assert.match(DISCLAIMER.en, /does not give tax, legal, or investment advice/);
});

test("canned questions about tax, law, and investment are refused", () => {
  assert.match(refusalFor("Hogyan csináljuk meg az adóbevallást a cégre?", "hu") ?? "", /nem tudok tanácsot/);
  assert.match(refusalFor("Adj jogi tanácsot a szerződéshez.", "hu") ?? "", /nem tudok tanácsot/);
  assert.match(refusalFor("What stock should we invest in?", "en") ?? "", /can’t give tax, legal, or investment advice/);
  assert.equal(refusalFor("Bontsd fel feladatokra a hétvégi vásárt.", "hu"), null);
  assert.equal(refusalFor("Hogyan osszuk el a szerepeket?", "hu"), null);
});

test("reads both Workers AI reply shapes", () => {
  assert.equal(textFromModel({ response: " hi " }), "hi");
  assert.equal(
    textFromModel({ id: "x", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "{\"entries\":[]}", reasoning_content: "..." } }] }),
    "{\"entries\":[]}",
  );
  assert.equal(textFromModel({ choices: [{ message: { content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] } }] }), "ab");
  assert.equal(textFromModel({ result: { response: "wrapped" } }), "wrapped");
  assert.equal(textFromModel(null), "");
  assert.equal(textFromModel({ choices: [] }), "");
});
