// node --test tests/posta.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  altraPagina, aSchermo, azioniComuni, daSalvare, destinatari, dopoSalvataggio, esitoIgnoto, letta, scritti, scrivi, vicina, type Voce,
} from "../web/posta/regole.ts";

const voce = (id: string, altro: Partial<Voce> = {}) => ({
  id, destinatario: `Cliente ${id}`, oggetto: "Ciao", corpo: "Testo", email: "a@b.it", cc: null,
  modificabili: ["corpo", "cc"], azioni: ["approva", "scarta"], ...altro,
}) as Voce;

test("è una modifica solo ciò che cambia davvero, e solo nei campi modificabili", () => {
  assert.deepEqual(daSalvare(voce("1"), { corpo: "Testo", cc: "" }), {});
  assert.deepEqual(daSalvare(voce("1", { cc: "x@y.it" }), { corpo: "Nuovo", cc: "", oggetto: "Altro" }), { corpo: "Nuovo", cc: "" });
});

test("si approva l'email intera, campi fissi compresi", () => {
  assert.deepEqual(aSchermo(voce("1"), { corpo: "" }), { oggetto: "Ciao", corpo: "", email: "a@b.it", cc: "" });
});

test("ciò che si scriveva non copre un'email diventata di sola lettura, né un'altra", () => {
  const modifiche = { id: "1", campi: { corpo: "Mio", oggetto: "Mio" }, base: {} };
  assert.deepEqual(scritti(voce("1"), modifiche), { corpo: "Mio" });
  assert.deepEqual(scritti(voce("1", { modificabili: [] }), modifiche), {});
  assert.deepEqual(scritti(voce("2"), modifiche), {});
  assert.deepEqual(scritti(voce("1"), null), {});
});

test("ciò che si è letto è il testo da cui si è partiti, anche se l'elenco si rilegge", () => {
  let m = scrivi(voce("1"), null, "corpo", "Mio");
  m = scrivi(voce("1"), m, "corpo", "Mio testo");
  assert.deepEqual(letta(voce("1", { avviso: "Occhio" }), m), { oggetto: "Ciao", corpo: "Testo", email: "a@b.it", cc: "", avviso: "Occhio" });
  const riletta = voce("1", { corpo: "Di un altro", oggetto: "Nuovo" });
  m = scrivi(riletta, m, "corpo", "Mio testo!");
  assert.equal(letta(riletta, m).corpo, "Testo"); // coperto da ciò che si scrive: non l'ha letto
  assert.equal(letta(riletta, m).oggetto, "Nuovo"); // questo a schermo si vede
  // riportato al testo vero, si riparte da quello
  m = scrivi(riletta, m, "corpo", "Di un altro");
  assert.equal(letta(riletta, m).corpo, "Di un altro");
  assert.equal(letta(riletta, scrivi(riletta, m, "corpo", "Ancora")).corpo, "Di un altro");
  assert.equal(letta(voce("2"), m).corpo, "Testo");
});

test("uno spazio ai bordi non fa sembrare cambiata l'email", () => {
  const prima = voce("1", { modificabili: ["email"], email: "vecchio@b.it" });
  let m = scrivi(prima, null, "email", "nuovo@b.it ");
  const salvata = voce("1", { modificabili: ["email"], email: "nuovo@b.it" }); // l'app ha tolto lo spazio
  assert.equal(letta(salvata, m).email, "nuovo@b.it");
  m = scrivi(salvata, m, "email", "nuovo@b.it, altro@b.it");
  assert.equal(letta(salvata, m).email, "nuovo@b.it");
});

test("ciò che si scrive durante un salvataggio riparte dal testo salvato", () => {
  const inviate = scrivi(voce("1"), null, "corpo", "Uno");
  const salvata = voce("1", { corpo: "Uno" });
  assert.equal(dopoSalvataggio(inviate, inviate, salvata), null);
  const ora = scrivi(voce("1"), inviate, "corpo", "Uno e due");
  assert.equal(letta(salvata, dopoSalvataggio(ora, inviate, salvata)).corpo, "Uno");
  const altra = scrivi(voce("2"), null, "corpo", "X");
  assert.equal(dopoSalvataggio(altra, inviate, salvata), altra);
});

test("non si sa se è partita solo quando la risposta non è dell'app", () => {
  for (const s of [null, 0, 500, 502, 504, 520, 524]) assert.equal(esitoIgnoto(s), true, String(s));
  for (const s of [403, 404, 409, 422, 503]) assert.equal(esitoIgnoto(s), false, String(s));
});

test("chiede conferma solo per i link che lasciano la pagina", () => {
  const qui = "https://a.it/posta?x=1";
  assert.equal(altraPagina("/contatti?q=2#b", qui), "/contatti?q=2#b");
  assert.equal(altraPagina("https://a.it/posta?id=3", qui), "/posta?id=3");
  for (const fermo of ["/posta?x=1", "#fondo", "https://b.it/contatti", "/api/file/1", "mailto:a@b.it"])
    assert.equal(altraPagina(fermo, qui), null, fermo);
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
  const n = (quanti: number) => destinatari(Array.from({ length: quanti }, (_, i) => voce(String(i + 1))));
  assert.deepEqual(n(2), ["Cliente 1", "Cliente 2"]);
  assert.deepEqual(n(6).slice(4), ["Cliente 5", "e un altro"]);
  assert.deepEqual(n(60).slice(4), ["Cliente 5", "e altri 55"]);
  assert.deepEqual(destinatari([voce("1"), voce("2", { email: null })], true), ["Cliente 1 <a@b.it>", "Cliente 2"]);
});
