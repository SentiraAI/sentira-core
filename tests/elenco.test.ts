// node --test tests/elenco.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { dallIndirizzo, filtra, impagina, nellIndirizzo } from "../web/elenco/filtra.ts";

const righe = [
  { nome: "Rossi Srl", auto: "Citroën Jumpy", tipo: "azienda" },
  { nome: "Mario Rossi", auto: null, tipo: "privato" },
];
const testo = (r: (typeof righe)[number]) => [r.nome, r.auto];
const tipo = { nome: "Tipo", voci: { azienda: "Azienda" }, vale: (r: (typeof righe)[number], v: string) => r.tipo === v };

test("cerca ogni parola, senza accenti né maiuscole, e somma i filtri", () => {
  assert.deepEqual(filtra(righe, " ROSSI ", testo).length, 2);
  assert.deepEqual(filtra(righe, "citroen rossi", testo), [righe[0]]);
  assert.deepEqual(filtra(righe, "null", testo), []);
  assert.deepEqual(filtra(righe, "rossi", testo, [tipo], { Tipo: "azienda" }), [righe[0]]);
  assert.equal(filtra(righe, "", testo, [tipo], { Tipo: "" }).length, 2);
});

test("l'indirizzo porta ricerca, scheda e pagina, e lascia stare il resto", () => {
  const search = nellIndirizzo("?vista=a&pagina=9", { cerca: " rossi & figli ", scheda: "privato", n: 2 });
  assert.equal(new URLSearchParams(search).get("vista"), "a");
  assert.deepEqual(dallIndirizzo(search, ["privato"]), { cerca: "rossi & figli", scheda: "privato", n: 2 });
  assert.equal(nellIndirizzo(search, { cerca: "", scheda: "", n: 0 }), "?vista=a");
  for (const p of ["0", "-1", "1.5", "x", "", "99999999"])
    assert.deepEqual(dallIndirizzo(`?pagina=${p}&scheda=altra`, ["privato"]), { cerca: "", scheda: "", n: 0 }, p);
});

test("la pagina resta valida quando le righe calano", () => {
  const n = Array.from({ length: 51 }, (_, i) => i);
  assert.deepEqual(impagina(n, 2, 25), { pagina: 2, pagine: 3, da: 50, visibili: [50] });
  assert.equal(impagina(n.slice(0, 10), 2, 25).pagina, 0);
  assert.deepEqual(impagina([], 0, 25), { pagina: 0, pagine: 1, da: 0, visibili: [] });
});
