/** Le voci del menu divise per gruppo. Lancia: `node --test tests/*.test.ts`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { perGruppo } from "../web/layout/nav.ts";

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

test("un'app senza gruppi ha un blocco solo, senza etichetta", () => {
  assert.deepEqual(perGruppo([{ url: "/" }, { url: "/a" }]), [{ gruppo: undefined, voci: [{ url: "/" }, { url: "/a" }] }]);
});
