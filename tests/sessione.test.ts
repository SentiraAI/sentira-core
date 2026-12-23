// node --test tests/sessione.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { esitoSessione } from "../web/auth/sessione.ts";

const risposta = (corpo: string, status = 200) => Promise.resolve(new Response(corpo, { status }));

test("dentro solo con autenticato: true", async () => {
  assert.equal(await esitoSessione(risposta('{"autenticato":true}')), "dentro");
  assert.equal(await esitoSessione(risposta('{"autenticato":"true"}')), "errore");
  assert.equal(await esitoSessione(risposta('{"autenticato":true}', 500)), "errore");
});

test("al login solo chi il server dice fuori", async () => {
  assert.equal(await esitoSessione(risposta('{"autenticato":false}')), "fuori");
  assert.equal(await esitoSessione(risposta("", 401)), "fuori");
});

test("rete giù, ricaricamento o risposta strana: errore, non login", async () => {
  assert.equal(await esitoSessione(Promise.reject(new TypeError("Load failed"))), "errore");
  assert.equal(await esitoSessione(risposta("<html>502</html>", 502)), "errore");
  assert.equal(await esitoSessione(risposta("<html>login di Access</html>")), "errore");
  assert.equal(await esitoSessione(risposta("null")), "errore");
});
