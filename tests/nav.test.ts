/** Le voci del menu divise per gruppo e i link che lasciano la pagina. Lancia: `node --test tests/*.test.ts`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { altraPagina, perGruppo } from "../web/layout/nav.ts";

test("prima le voci senza gruppo, poi i gruppi nell'ordine in cui compaiono", () => {
  const voci = [
    { url: "/posta", gruppo: "Lavoro" },
    { url: "/" },
    { url: "/archivio", gruppo: "Archivio" },
    { url: "/lead", gruppo: "Lavoro" },
  ];
  assert.deepEqual(
    perGruppo(voci).map((g) => [g.gruppo, g.voci.map((v) => v.url)]),
    [[undefined, ["/"]], ["Lavoro", ["/posta", "/lead"]], ["Archivio", ["/archivio"]]],
  );
});

test("con del testo non salvato si chiede solo per i link che lasciano la pagina", () => {
  const qui = "https://a.it/posta?x=1";
  assert.equal(altraPagina("/contatti?q=2#b", qui), "/contatti?q=2#b");
  assert.equal(altraPagina("https://a.it/posta?id=3", qui), "/posta?id=3");
  for (const fermo of ["/posta?x=1", "#fondo", "https://b.it/contatti", "/api/file/1", "mailto:a@b.it"])
    assert.equal(altraPagina(fermo, qui), null, fermo);
});

test("un'app senza gruppi ha un blocco solo, senza etichetta", () => {
  assert.deepEqual(perGruppo([{ url: "/" }, { url: "/a" }]), [{ gruppo: undefined, voci: [{ url: "/" }, { url: "/a" }] }]);
});
