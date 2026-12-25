// node --test tests/posta.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aSchermo, azioniComuni, daSalvare, nomi, vicina, type Voce } from "../web/posta/regole.ts";

const voce = (id: string, altro: Partial<Voce> = {}) => ({
  id, destinatario: `Cliente ${id}`, oggetto: "Ciao", corpo: "Testo", email: "a@b.it", cc: null,
  modificabili: ["corpo", "cc"], azioni: ["approva", "scarta"], ...altro,
}) as Voce;

test("è una modifica solo ciò che cambia davvero, e solo nei campi modificabili", () => {
  assert.deepEqual(daSalvare(voce("1"), { corpo: "Testo", cc: "" }), {});
  assert.deepEqual(daSalvare(voce("1", { cc: "x@y.it" }), { corpo: "Nuovo", cc: "", oggetto: "Altro" }), { corpo: "Nuovo", cc: "" });
  assert.deepEqual(aSchermo(voce("1"), { corpo: "" }), { corpo: "", cc: "" });
});

test("dopo una decisione si passa alla successiva, dall'ultima alla precedente", () => {
  const righe = [voce("1"), voce("2"), voce("3")];
  assert.equal(vicina(righe, "2")?.id, "3");
  assert.equal(vicina(righe, "3")?.id, "2");
  assert.equal(vicina([righe[0]], "1"), null);
  assert.equal(vicina(righe, "assente"), null);
});

test("in massa solo le azioni che valgono per tutte", () => {
  assert.deepEqual(azioniComuni([voce("1"), voce("2", { azioni: ["scarta"] })]), ["scarta"]);
  assert.deepEqual(azioniComuni([]), []);
});

test("la conferma nomina i primi cinque", () => {
  const n = (quanti: number) => nomi(Array.from({ length: quanti }, (_, i) => voce(String(i + 1))));
  assert.equal(n(2), "Cliente 1, Cliente 2");
  assert.match(n(6), /Cliente 5 e un altro$/);
  assert.match(n(60), /Cliente 5 e altri 55$/);
});
