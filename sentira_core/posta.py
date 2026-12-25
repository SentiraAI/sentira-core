"""Le email che aspettano il sì di una persona: stessi stati, stesse route e stessa
pagina (`sentira-core/posta`) in ogni prodotto. L'invio e le regole restano nell'app.

    from sentira_core.posta import Voce, crea_posta

    posta = crea_posta(elenco=_elenco, conta=_conta, leggi=_leggi, modifica=_modifica,
                       approva=_approva, scarta=_scarta, rimanda=_rimanda)
    app.include_router(posta.router, dependencies=protected)

Le funzioni sono dell'app, sincrone, e dicono di no con `HTTPException(409, "perché")`:

    elenco(stato, cerca, limite, da) -> (list[Voce], totale)
    conta() -> {stato: quante}
    leggi(id) -> Voce | None
    modifica(id, campi)              solo i campi davvero cambiati
    approva(id, chi)                 qui l'app invia; se non è partita solleva
    scarta(id, motivo, chi)
    rimanda(id, giorni, chi)
    ripristina(id, chi)

`chi` è la dipendenza FastAPI che dà il nome di chi decide, ruoli compresi.

Le garanzie sono qui: una decisione alla volta, con lo stato riletto prima di agire, quindi
un doppio clic non spedisce due volte; parte il testo che c'era a schermo; un'approvazione
è riuscita solo se la voce risulta inviata.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from typing import Any, Callable, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator

log = logging.getLogger("posta")

Stato = Literal["da_approvare", "rimandata", "inviata", "scartata", "errore"]
Campo = Literal["oggetto", "corpo", "email", "cc"]
Azione = Literal["approva", "scarta", "rimanda", "ripristina"]

STATI: tuple[Stato, ...] = ("da_approvare", "rimandata", "inviata", "scartata", "errore")


class Dettaglio(BaseModel):
    nome: str
    valore: str
    url: str | None = None

    @field_validator("url")
    @classmethod
    def _solo_web(cls, url: str | None) -> str | None:
        """Gli indirizzi arrivano anche da fuori (landing, banner): niente `javascript:`."""
        return url if url and url.lower().startswith(("https://", "http://", "/")) else None


class Voce(BaseModel):
    id: str                          # sta nell'URL: niente «/»
    stato: Stato
    destinatario: str                # nome leggibile
    email: str | None = None
    cc: str | None = None
    oggetto: str
    corpo: str
    creata_il: str | None = None     # date ISO
    inviata_il: str | None = None
    rimandata_al: str | None = None
    avviso: str | None = None        # da leggere prima di approvare: blocca l'approvazione in massa
    errore: str | None = None        # perché l'invio non è riuscito
    etichetta: str | None = None
    dettagli: list[Dettaglio] = []
    allegati: list[str] = []
    modificabili: list[Campo] = []   # vuota = sola lettura
    # Cosa si può fare adesso. None = la regola di `_di_solito`; l'app la scrive solo se
    # per lei è diverso (es. una scartata che non torna indietro: []).
    azioni: list[Azione] | None = None
    extra: dict[str, Any] = {}       # dati che solo l'app sa disegnare


class Campi(BaseModel):
    oggetto: str | None = Field(None, max_length=500)
    corpo: str | None = Field(None, max_length=100_000)
    email: str | None = Field(None, max_length=2000)   # può essere più di un indirizzo
    cc: str | None = Field(None, max_length=2000)


class Decisione(BaseModel):
    motivo: str | None = Field(None, max_length=1000)
    giorni: int = Field(7, ge=1, le=365)


class DecisioneIn(Decisione):
    # Ciò che la persona ha davanti quando approva: parte quello, non un testo salvato
    # nel frattempo da un'altra scheda.
    campi: Campi | None = None


class InsiemeIn(Decisione):
    ids: list[str] = Field(min_length=1, max_length=500)
    azione: Azione


@dataclass
class Posta:
    router: APIRouter


def _nessuno() -> None:
    return None


def crea_posta(*, elenco: Callable, conta: Callable, leggi: Callable, modifica: Callable,
               approva: Callable, scarta: Callable, rimanda: Callable | None = None,
               ripristina: Callable | None = None, chi: Callable | None = None) -> Posta:
    router = APIRouter(prefix="/api/posta", tags=["posta"])
    chi_decide = Depends(chi or _nessuno)
    facoltative = [n for n, f in (("rimanda", rimanda), ("ripristina", ripristina)) if f]
    # ponytail: lock di processo, una decisione alla volta su tutta la posta. Basta finché
    # l'app gira con un solo worker; con più worker serve una UPDATE condizionata nell'app.
    lock = threading.Lock()

    def _di_solito(stato: Stato) -> list[str]:
        if stato == "da_approvare":
            return ["approva", "rimanda", "scarta"]
        if stato == "inviata":
            return []
        if ripristina:   # prima torna fra quelle da approvare, dove si rilegge
            return ["ripristina", "scarta"] if stato == "rimandata" else ["ripristina"]
        return [] if stato == "scartata" else ["approva", "scarta"]

    def _completa(voce: Voce) -> Voce:
        azioni = _di_solito(voce.stato) if voce.azioni is None else voce.azioni
        return voce.model_copy(update={
            "azioni": [a for a in azioni if a in ("approva", "scarta", *facoltative)],
            "modificabili": [] if voce.stato == "inviata" else voce.modificabili})

    def _voce(id: str) -> Voce:
        voce = leggi(id)
        if voce is None:
            raise HTTPException(404, "Email non trovata")
        return _completa(voce)

    def _salva(voce: Voce, campi: Campi) -> None:
        nuovi = {k: v for k, v in campi.model_dump(exclude_none=True).items()
                 if v != (getattr(voce, k) or "")}
        if any(k not in voce.modificabili for k in nuovi):
            raise HTTPException(409, "Questa email non si può più modificare")
        if nuovi:
            modifica(voce.id, nuovi)

    def _esegui(azione: Azione, id: str, d: Decisione, nome: str | None,
                campi: Campi | None = None, in_massa: bool = False) -> Voce:
        if azione not in ("approva", "scarta", *facoltative):
            raise HTTPException(404, "Azione non disponibile")
        with lock:
            voce = _voce(id)
            if azione not in voce.azioni:
                raise HTTPException(409, "Questa email è già stata inviata" if voce.stato == "inviata"
                                    else "Questa email è cambiata nel frattempo: ricarica la pagina")
            if azione == "scarta":
                scarta(id, d.motivo, nome)
            elif azione == "rimanda":
                rimanda(id, d.giorni, nome)
            elif azione == "ripristina":
                ripristina(id, nome)
            else:
                if in_massa and voce.avviso:   # in massa il testo non si vede
                    raise HTTPException(409, "Ha un avviso: aprila e controllala prima di inviarla")
                if campi:
                    _salva(voce, campi)
                approva(id, nome)
            dopo = _voce(id)
        if azione == "approva" and dopo.stato != "inviata":
            raise HTTPException(502, dopo.errore or "L'email non è partita")
        return dopo

    def _conteggi() -> dict[str, int]:
        return {**dict.fromkeys(STATI, 0), **conta()}

    @router.get("")
    def leggi_elenco(stato: Stato = "da_approvare", cerca: str = Query("", max_length=200),
                     limite: int = Query(50, ge=1, le=500), da: int = Query(0, ge=0)) -> dict:
        righe, totale = elenco(stato, cerca.strip(), limite, da)
        return {"righe": [_completa(r) for r in righe], "totale": totale,
                "conteggi": _conteggi(), "azioni": facoltative}

    @router.get("/conteggi")
    def leggi_conteggi() -> dict[str, int]:
        return _conteggi()

    @router.post("/insieme")
    def insieme(body: InsiemeIn, nome: Any = chi_decide) -> dict:
        if body.azione not in ("approva", "scarta", *facoltative):
            raise HTTPException(404, "Azione non disponibile")
        fatte, fallite = 0, []
        for id in dict.fromkeys(body.ids):
            try:
                _esegui(body.azione, id, body, nome, in_massa=True)
                fatte += 1
            except HTTPException as e:
                fallite.append({"id": id, "errore": str(e.detail)})
            except Exception:  # noqa: BLE001 — una riga non ferma le altre
                log.exception("posta: %s di %s", body.azione, id)
                fallite.append({"id": id, "errore": "Qualcosa non ha funzionato. Riprova fra poco"})
        return {"fatte": fatte, "fallite": fallite}

    @router.get("/{id}")
    def leggi_voce(id: str) -> Voce:
        return _voce(id)

    @router.patch("/{id}", dependencies=[chi_decide])
    def modifica_voce(id: str, campi: Campi) -> Voce:
        with lock:
            _salva(_voce(id), campi)
            return _voce(id)

    # Un'eccezione che non è HTTPException risale: errorreport la segnala, al client
    # arriva un 500 senza dettagli.
    @router.post("/{id}/{azione}")
    def decidi(id: str, azione: Azione, body: DecisioneIn | None = None,
               nome: Any = chi_decide) -> Voce:
        body = body or DecisioneIn()
        return _esegui(azione, id, body, nome, campi=body.campi)

    return Posta(router=router)
