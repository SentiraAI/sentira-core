"""I contrasti del tema, misurati sui token di `web/stili.css` invece che a occhio.

Testo 4,5:1 (WCAG 1.4.3), bordo dei campi e fuoco 3:1 (1.4.11), in entrambi i temi.
`--border` separa le superfici e non ha soglia: il bordo di un campo è `--input`.
"""

from __future__ import annotations

import math
import re
from pathlib import Path

import pytest

WEB = Path(__file__).resolve().parents[1] / "web"
CSS = (WEB / "stili.css").read_text(encoding="utf-8")

SUPERFICI = ["background", "card", "muted", "popover", "sidebar"]
TESTI = ["foreground", "muted-foreground", "primary", "success", "warning", "destructive"]
# (testo, fondo pieno): bottoni, contatori, segnali
SOPRA = [(f"{t}-foreground", t) for t in
         ("primary", "secondary", "success", "warning", "destructive", "card", "popover")]
# Velature usate dai componenti: colore sopra sé stesso, con l'opacità più alta (hover)
VELATURE = [("destructive", {"scuro": 0.20, "chiaro": 0.15})]


def _blocco(selettore: str) -> dict[str, str]:
    corpo = re.search(r"^%s \{(.*?)^\}" % re.escape(selettore), CSS, re.S | re.M)
    assert corpo, f"manca il blocco {selettore}"
    return dict(re.findall(r"--([\w-]+):\s*([^;]+);", corpo.group(1)))


SCURO = _blocco(":root")
TEMI = {"scuro": SCURO, "chiaro": SCURO | _blocco('[data-theme="light"]')}


def _srgb(tema: str, nome: str) -> tuple[float, ...]:
    """Il token come lo dipinge il browser: sRGB con gamma, canali tagliati a 0-1."""
    valore = TEMI[tema][nome]
    if rimando := re.fullmatch(r"var\(--([\w-]+)\)", valore):
        return _srgb(tema, rimando.group(1))
    l, c, h = map(float, re.fullmatch(r"oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)", valore).groups())
    a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
    x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    z = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    lineari = (4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
               -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
               -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z)
    return tuple(12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
                 for v in (min(1.0, max(0.0, v)) for v in lineari))


def _luminanza(rgb: tuple[float, ...]) -> float:
    r, g, b = (v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrasto(primo: tuple[float, ...], secondo: tuple[float, ...]) -> float:
    alto, basso = sorted((_luminanza(primo), _luminanza(secondo)), reverse=True)
    return (alto + 0.05) / (basso + 0.05)


@pytest.mark.parametrize("tema", TEMI)
def test_contrasti_wcag_aa(tema):
    coppie = [(t, s, 4.5) for t in TESTI for s in SUPERFICI]
    coppie += [(t, s, 4.5) for t, s in SOPRA]
    coppie += [(t, s, 3.0) for t in ("input", "ring") for s in SUPERFICI]
    misure = {f"{t} su {s}": (contrasto(_srgb(tema, t), _srgb(tema, s)), minimo)
              for t, s, minimo in coppie}
    for nome, opacita in VELATURE:
        colore = _srgb(tema, nome)
        for s in SUPERFICI:
            q = opacita[tema]
            fondo = tuple(q * a + (1 - q) * b for a, b in zip(colore, _srgb(tema, s)))
            misure[f"{nome} su {nome}/{q:.0%} su {s}"] = (contrasto(colore, fondo), 4.5)
    basse = {k: round(v, 2) for k, (v, minimo) in misure.items() if v < minimo}
    assert not basse, f"tema {tema}: {basse}"


# Ciò che rimette il testo sotto soglia, o sotto i 12 px, anche con i token giusti
VIETATE = re.compile(
    r"(?<![\w-])(text-(?:muted-|sidebar-)?foreground/\d+|text-primary/\d+|text-\[(?:\d|1[01])px\]"
    r"|uppercase|tracking-(?:\[|wide))")


def test_niente_testo_sbiadito_minuscolo_o_maiuscolo_spaziato():
    trovate = [f"{f.relative_to(WEB)}: {m.group()}" for f in sorted(WEB.rglob("*.tsx"))
               for m in VIETATE.finditer(f.read_text(encoding="utf-8"))]
    assert not trovate, trovate
