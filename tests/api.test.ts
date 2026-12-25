// node --test tests/api.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, getJson } from "../web/api/cliente.ts";

async function errore(corpo: string, status: number): Promise<ApiError> {
  globalThis.fetch = async () => new Response(corpo, { status });
  return getJson("/api/x").then(() => assert.fail("doveva fallire"), (e) => e);
}

test("il motivo scritto dall'app arriva com'è, anche con un 500", async () => {
  assert.equal((await errore('{"detail":"Casella piena"}', 409)).message, "Casella piena");
  assert.equal((await errore('{"detail":"Database pieno"}', 500)).message, "Database pieno");
  assert.equal((await errore('{"detail":[{"msg":"Troppo lungo"}]}', 422)).message, "Troppo lungo");
});

test("ciò che non ha scritto l'app non si mostra", async () => {
  for (const [corpo, status] of [["Internal Server Error", 500], ["<html>Bad gateway</html>", 502], ["", 504], ["error code: 520", 520], ['{"altro":1}', 500]] as const) {
    const e = await errore(corpo, status);
    assert.equal(e.message, "Qualcosa non ha funzionato. Riprova fra poco");
    assert.equal(e.status, status);
  }
});
