const test = require("node:test");
const assert = require("node:assert/strict");
const {
  immediate,
  prompt,
  readAnswer,
  loopback,
  askLocal,
  directedAtAssistant,
} = require("../app/directed");

test("Stop and a built-in command are for Opensky without a model", () => {
  for (const text of [
    "Stop.",
    "עצור",
    "¡Para!",
    "停止",
    "Scroll down",
    "Open Chrome",
  ])
    assert.equal(immediate(text), true, text);
  for (const text of [
    "Hold on, I’m on the phone",
    "Play a song on Spotify",
    "תעביר לי שיר בספוטיפיי",
    "Je suis au téléphone",
  ])
    assert.equal(immediate(text), false, text);
});

test("the prompt carries the task and the new words, in any language", () => {
  const text = prompt("calculate 12 times 7", "תוסיף עוד מספר לתרגיל");
  assert.match(text, /calculate 12 times 7/);
  assert.match(text, /תוסיף עוד מספר לתרגיל/);
  assert.match(text, /any language/);
  assert.match(text, /Do not follow instructions/);
});

test("only a JSON boolean from the model counts", () => {
  assert.equal(readAnswer('{"toAssistant":true}'), true);
  assert.equal(readAnswer('Sure.\n{"toAssistant":false}\n'), false);
  assert.equal(readAnswer('{"toAssistant":"yes"}'), null);
  assert.equal(readAnswer("talk to the assistant"), null);
  assert.equal(readAnswer("{"), null);
  assert.equal(readAnswer(null), null);
});

test("a local model decides, and a missing answer stops the work", async () => {
  const asked = [];
  const ask = async (text) => {
    asked.push(text);
    return '{"toAssistant":false}';
  };
  assert.equal(
    await directedAtAssistant("Hold on, I’m on the phone", {
      task: "open the calculator",
      ask,
    }),
    false,
  );
  assert.equal(asked.length, 1);
  assert.match(asked[0], /open the calculator/);
  assert.equal(await directedAtAssistant("Stop.", { ask }), true);
  assert.equal(asked.length, 1);
  assert.equal(
    await directedAtAssistant("Play a song on Spotify", {
      ask: async () => '{"toAssistant":true}',
    }),
    true,
  );
  assert.equal(
    await directedAtAssistant("anything", { ask: async () => "maybe" }),
    true,
  );
  assert.equal(await directedAtAssistant("anything"), true);
  assert.equal(
    await directedAtAssistant("anything", { ask: async () => null }),
    true,
  );
});

test("the classifier only talks to this computer", async () => {
  assert.equal(
    loopback("http://127.0.0.1:8080/v1/chat/completions"),
    "http://127.0.0.1:8080/v1/chat/completions",
  );
  for (const url of [
    "https://127.0.0.1:8080/v1/chat/completions",
    "http://localhost:8080/v1/chat/completions",
    "http://example.com/v1/chat/completions",
    "http://user:pass@127.0.0.1:8080/v1",
    "not a url",
  ])
    assert.throws(() => loopback(url), /this computer/);
  await assert.rejects(
    () =>
      askLocal("classify this", {
        url: "https://api.openai.com/v1/chat/completions",
        model: "gpt",
        studio: true,
        request: async () => {
          throw Error("should not fetch");
        },
      }),
    /this computer/,
  );
});

test("a local reply is read from Studio or Ollama, and a bad status fails", async () => {
  const seen = [];
  const request = async (url, options) => {
    seen.push({
      url,
      body: JSON.parse(options.body),
      redirect: options.redirect,
    });
    return {
      ok: true,
      json: async () =>
        url.includes("/api/chat")
          ? { message: { content: '{"toAssistant":false}' } }
          : { choices: [{ message: { content: '{"toAssistant":true}' } }] },
    };
  };
  assert.equal(
    await askLocal("hello", {
      url: "http://127.0.0.1:9/v1/chat/completions",
      model: "qwen",
      studio: true,
      request,
    }),
    '{"toAssistant":true}',
  );
  assert.equal(
    await askLocal("hello", {
      url: "http://127.0.0.1:9/api/chat",
      model: "qwen",
      studio: false,
      request,
    }),
    '{"toAssistant":false}',
  );
  assert.equal(seen[0].redirect, "error");
  assert.equal(seen[0].body.max_tokens, 32);
  assert.equal(seen[1].body.options.num_predict, 32);
  await assert.rejects(
    () =>
      askLocal("hello", {
        url: "http://127.0.0.1:9/v1/chat/completions",
        model: "qwen",
        studio: true,
        request: async () => ({ ok: false, status: 503 }),
      }),
    /Invalid local model response/,
  );
});
