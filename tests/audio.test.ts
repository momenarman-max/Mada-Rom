import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { voiceCommand, listen } from "../lib/audio";

test("only on-device recognition is started, and cancellation during the language check prevents microphone access", async () => {
  let starts = 0;
  const requests: string[] = [];
  const commands: string[] = [];
  let send: (text: string) => void = () => {};
  class LocalEngine {
    static async available(options: {
      langs: string[];
      processLocally: boolean;
    }) {
      assert.equal(options.processLocally, true);
      const lang = options.langs[0];
      requests.push(lang);
      if (lang === "ar-SA") throw new RangeError();
      return lang === "ar-EG" ? "available" : "unavailable";
    }
    lang = "";
    private local = false;
    set processLocally(value: boolean) {
      this.local = value;
    }
    onresult!: (e: unknown) => void;
    start() {
      assert.equal(this.local, true);
      assert.equal(this.lang, "ar-EG");
      starts++;
      send = (text) =>
        this.onresult({ resultIndex: 0, results: [[{ transcript: text }]] });
    }
    abort() {
      starts--;
    }
  }
  const windowStub: { SpeechRecognition?: typeof LocalEngine } = {};
  Object.defineProperty(globalThis, "window", {
    value: windowStub,
    configurable: true,
  });
  const open = (signal?: AbortSignal) =>
    listen(
      "ar",
      (word) => commands.push(word),
      () => {},
      signal,
    );
  try {
    assert.equal(await open(), null);
    windowStub.SpeechRecognition = LocalEngine;
    const halt = await open();
    assert.deepEqual(requests, ["ar-SA", "ar-EG"]);
    assert.equal(starts, 1);
    send("ابدأ");
    send("لا تعتمد");
    halt?.();
    send("اعتمد");
    assert.equal(starts, 0);
    assert.deepEqual(commands, ["start"]);
    const controller = new AbortController();
    const pending = open(controller.signal);
    controller.abort();
    assert.equal(await pending, null);
    assert.equal(starts, 0);
    assert.equal(
      await listen(
        "en",
        () => {},
        () => {},
      ),
      null,
    );
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

test("voice commands require an explicit standalone instruction in Arabic or English", () => {
  for (const [input, expected] of [
    ["START.", "start"],
    ["  إِبْدَأْ! ", "start"],
    ["stop", "stop"],
    ["أوقف", "stop"],
    ["أعد", "repeat"],
    ["إعادة", "repeat"],
    ["اعتمد", "accept"],
    ["Accept!", "accept"],
  ]) {
    assert.equal(voiceCommand(input), expected, input);
  }
  for (const input of [
    "",
    "restart",
    "do not accept",
    "acceptance",
    "stopwatch",
    "لا تعتمد",
    "احفظ لاحقا",
    "لا تبدأ",
    "ابدأ الحركة الآن",
    "please repeat or accept",
  ]) {
    assert.equal(voiceCommand(input), null, input);
  }
});

test("all bilingual movement prompts and cues have distinct, audible, complete mono PCM files", () => {
  const seen = new Set<string>();
  for (const lang of ["ar", "en"]) {
    for (const name of [
      ...Array.from({ length: 44 }, (_, i) => i + 1),
      "start",
      "ready",
      "done",
    ]) {
      const b = readFileSync("public/guidance/" + lang + "/" + name + ".wav");
      assert.equal(b.toString("ascii", 0, 4), "RIFF");
      assert.equal(b.readUInt32LE(4), b.length - 8);
      assert.equal(b.toString("ascii", 8, 12), "WAVE");
      assert.equal(b.readUInt16LE(20), 1);
      assert.equal(b.readUInt16LE(22), 1);
      assert.equal(b.readUInt32LE(24), 22050);
      assert.equal(b.readUInt16LE(34), 16);
      const pos = b.indexOf("data") + 8;
      assert.ok(pos >= 44);
      assert.equal(b.readUInt32LE(pos - 4), b.length - pos);
      assert.ok(b.length - pos > 22050);
      let peak = 0;
      for (let i = pos; i < b.length; i += 2)
        peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
      assert.ok(peak > 100);
      seen.add(createHash("sha256").update(b.subarray(pos)).digest("hex"));
    }
  }
  assert.equal(seen.size, 94);
});
