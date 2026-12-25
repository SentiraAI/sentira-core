"""La posta da approvare: niente parte due volte, niente parte senza che si sappia chi."""

import threading
import time
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from sentira_core import posta
from sentira_core.posta import Dettaglio, Voce, crea_posta


def _app(voci, *, chi=None, senza=(), approva=None):
    archivio = {v.id: v for v in voci}
    chiamate = []

    def cambia(id, **campi):
        archivio[id] = archivio[id].model_copy(update=campi)

    def invia(id, nome):
        chiamate.append(("approva", id, nome, archivio[id].corpo))
        cambia(id, stato="inviata")

    def passo(azione, stato):
        def fai(id, *resto):
            chiamate.append((azione, id, *resto))
            cambia(id, stato=stato)
        return fai

    def conta():
        return {s: sum(v.stato == s for v in archivio.values()) for s in {v.stato for v in archivio.values()}}

    funzioni = dict(
        elenco=lambda stato, cerca, limite, da: (
            [v for v in archivio.values() if v.stato == stato][da:da + limite], conta().get(stato, 0)),
        conta=conta, leggi=archivio.get,
        modifica=lambda id, campi: (chiamate.append(("modifica", id, campi)), cambia(id, **campi)),
        approva=(lambda id, nome: approva(id, nome, invia, cambia)) if approva else invia,
        scarta=passo("scarta", "scartata"), rimanda=passo("rimanda", "rimandata"),
        ripristina=passo("ripristina", "da_approvare"), chi=chi)
    app = FastAPI()
    app.include_router(crea_posta(**{k: f for k, f in funzioni.items() if k not in senza}).router)
    return SimpleNamespace(client=TestClient(app, raise_server_exceptions=False), voci=archivio, chiamate=chiamate)


def _voce(id="1", **altro):
    return Voce(**{"id": id, "stato": "da_approvare", "destinatario": f"Cliente {id}", "email": "a@b.it",
                   "oggetto": "Ciao", "corpo": "Testo", "modificabili": ["oggetto", "corpo", "cc"], **altro})


def test_due_approvazioni_insieme_inviano_una_volta_sola():
    dentro = threading.Event()

    def lenta(id, nome, invia, cambia):
        dentro.set()
        time.sleep(0.2)
        invia(id, nome)

    p = _app([_voce()], approva=lenta)
    esiti = []
    prima = threading.Thread(target=lambda: esiti.append(p.client.post("/api/posta/1/approva")))
    prima.start()
    assert dentro.wait(5)
    seconda = p.client.post("/api/posta/1/approva")   # arriva mentre la prima sta inviando
    prima.join(5)

    assert esiti[0].status_code == 200 and esiti[0].json()["stato"] == "inviata"
    assert seconda.status_code == 409 and "già stata inviata" in seconda.json()["detail"]
    assert len(p.chiamate) == 1


def test_insieme_non_si_ferma_agli_errori():
    def a_volte(id, nome, invia, cambia):
        if id == "2":
            raise HTTPException(409, "già contattata il 03/12/2026")
        if id == "3":
            raise RuntimeError("password=segreta")
        if id == "4":   # l'app non solleva ma l'email non è partita
            return cambia(id, stato="errore", errore="casella piena")
        invia(id, nome)

    p = _app([_voce("1"), _voce("2"), _voce("3"), _voce("4"), _voce("5", avviso="controlla il nome"),
              _voce("6", stato="inviata"), _voce("7")], approva=a_volte)
    r = p.client.post("/api/posta/insieme",
                      json={"ids": ["1", "2", "3", "4", "5", "6", "assente", "7", "7"], "azione": "approva"})

    assert r.status_code == 200 and r.json()["fatte"] == 2
    errori = {f["id"]: f["errore"] for f in r.json()["fallite"]}
    assert errori["2"] == "già contattata il 03/12/2026"
    assert "segreta" not in r.text and "guarda fra le inviate" in errori["3"]
    assert errori["4"] == "casella piena"
    assert "avviso" in errori["5"]
    assert set(errori) == {"2", "3", "4", "5", "6", "assente"}
    assert [c[1] for c in p.chiamate] == ["1", "7"]


def test_chi_arriva_alle_funzioni_e_un_403_blocca_ogni_scrittura():
    def approvatore(x_utente: str = Header("")):
        if x_utente != "anna":
            raise HTTPException(403, "Serve il ruolo approvatore")
        return "Anna"

    p = _app([_voce("1"), _voce("2")], chi=approvatore)
    scritture = [("PATCH", "/api/posta/1", {"corpo": "x"}), ("POST", "/api/posta/1/approva", None),
                 ("POST", "/api/posta/1/scarta", None), ("POST", "/api/posta/1/rimanda", None),
                 ("POST", "/api/posta/1/ripristina", None),
                 ("POST", "/api/posta/insieme", {"ids": ["1"], "azione": "approva"})]
    for metodo, url, corpo in scritture:
        assert p.client.request(metodo, url, json=corpo).status_code == 403, url
    assert p.chiamate == []
    assert p.client.get("/api/posta").status_code == 200   # leggere si può

    anna = {"x-utente": "anna"}
    p.client.post("/api/posta/1/rimanda", json={"giorni": 3}, headers=anna)
    p.client.post("/api/posta/1/ripristina", headers=anna)
    p.client.post("/api/posta/1/scarta", json={"motivo": "doppione"}, headers=anna)
    p.client.post("/api/posta/insieme", json={"ids": ["2"], "azione": "approva"}, headers=anna)
    assert p.chiamate == [("rimanda", "1", 3, "Anna"), ("ripristina", "1", "Anna"),
                          ("scarta", "1", "doppione", "Anna"), ("approva", "2", "Anna", "Testo")]


def test_azioni_che_l_app_non_ha():
    p = _app([_voce("1"), _voce("2", stato="scartata")], senza=("rimanda", "ripristina"))
    r = p.client.get("/api/posta").json()
    assert r["azioni"] == [] and r["righe"][0]["azioni"] == ["approva", "scarta"]
    assert r["conteggi"] == {"da_approvare": 1, "rimandata": 0, "inviata": 0, "scartata": 1, "errore": 0}
    assert p.client.post("/api/posta/1/rimanda").status_code == 404
    assert p.client.post("/api/posta/insieme", json={"ids": ["1"], "azione": "ripristina"}).status_code == 404
    assert p.client.post("/api/posta/2/approva").status_code == 409   # scartata: non parte
    assert p.chiamate == []

    completa = _app([_voce("1"), _voce("2", azioni=[])])
    r = completa.client.get("/api/posta").json()
    assert r["azioni"] == ["rimanda", "ripristina"]
    assert [v["azioni"] for v in r["righe"]] == [["approva", "rimanda", "scarta"], []]
    assert completa.client.post("/api/posta/2/approva").status_code == 409


def test_eccezione_senza_dettagli_al_client():
    def rotta(*_):
        raise RuntimeError("smtp://utente:segreta@host")

    p = _app([_voce()], approva=rotta)
    r = p.client.post("/api/posta/1/approva")
    assert r.status_code == 500 and "segreta" not in r.text
    p.voci["1"] = _voce()
    assert p.client.post("/api/posta/1/scarta").status_code == 200   # il lock non resta chiuso


def test_parte_il_testo_a_schermo_e_solo_se_si_salva():
    p = _app([_voce(cc="x@y.it")])
    r = p.client.post("/api/posta/1/approva",
                      json={"campi": {"oggetto": "Ciao", "corpo": "Corretto", "cc": ""}})
    assert r.status_code == 200
    # solo i campi cambiati, e il cc svuotato arriva come ""
    assert p.chiamate == [("modifica", "1", {"corpo": "Corretto", "cc": ""}), ("approva", "1", None, "Corretto")]
    assert p.client.patch("/api/posta/1", json={"corpo": "dopo"}).status_code == 409   # già inviata

    bloccata = _app([_voce(modificabili=["corpo"])])
    r = bloccata.client.post("/api/posta/1/approva", json={"campi": {"email": "altro@b.it"}})
    assert r.status_code == 409 and bloccata.chiamate == []


def test_invio_non_riuscito_dice_il_motivo_con_un_409():
    p = _app([_voce()], approva=lambda id, nome, invia, cambia: cambia(id, stato="errore", errore="Casella piena"))
    r = p.client.post("/api/posta/1/approva")   # un 502 lo riscriverebbe il proxy
    assert (r.status_code, r.json()["detail"]) == (409, "Casella piena")


@pytest.mark.parametrize("campo", ["oggetto", "corpo", "email", "cc"])
def test_non_parte_se_cio_che_si_e_letto_e_cambiato(campo):
    letta = {"oggetto": "Ciao", "corpo": "Testo", "email": "a@b.it", "cc": ""}
    p = _app([_voce(modificabili=[], **{campo: "nuovo"})])
    for url, corpo in [("/api/posta/1/approva", {"campi": letta}),
                       ("/api/posta/insieme", {"ids": ["1"], "azione": "approva", "campi": {"1": letta}})]:
        r = p.client.post(url, json=corpo)
        assert "è cambiata nel frattempo" in r.text
    assert p.chiamate == []
    r = p.client.post("/api/posta/1/approva", json={"campi": {**letta, campo: "nuovo"}})
    assert r.status_code == 200


def test_un_avviso_nuovo_ferma_l_invio():
    p = _app([_voce(avviso="Controlla il nome")])
    for letto in ({}, {"letto": {"corpo": "Testo"}}, {"letto": {"avviso": "Un altro"}}):
        r = p.client.post("/api/posta/1/approva", json=letto)
        assert r.status_code == 409 and "avviso da leggere" in r.json()["detail"]
    assert p.chiamate == []
    r = p.client.post("/api/posta/1/approva", json={"letto": {"avviso": "Controlla il nome"}})
    assert r.status_code == 200


@pytest.mark.parametrize("cambiato", ["oggetto", "corpo", "email", "cc"])
@pytest.mark.parametrize("corretto", ["oggetto", "corpo"])
def test_la_correzione_di_un_altro_non_si_perde(corretto, cambiato):
    """Fra la lettura e il clic un'altra scheda ha salvato `cambiato`; la persona ha corretto `corretto`."""
    letto = {"oggetto": "Ciao", "corpo": "Testo", "email": "a@b.it", "cc": ""}
    campi = {**letto, corretto: "Mio"}
    p = _app([_voce(modificabili=["oggetto", "corpo", "email", "cc"], **{cambiato: "di@altri.it"})])
    for metodo, url, corpo in [
            ("POST", "/api/posta/1/approva", {"campi": campi, "letto": letto}),
            ("POST", "/api/posta/1/approva", {"letto": letto}),
            ("PATCH", "/api/posta/1", {corretto: "Mio", "letto": letto}),
            ("POST", "/api/posta/insieme",
             {"ids": ["1"], "azione": "approva", "campi": {"1": campi}, "letto": {"1": letto}})]:
        r = p.client.request(metodo, url, json=corpo)
        assert "è cambiata nel frattempo" in r.text
        assert r.status_code == (200 if url.endswith("insieme") else 409)
    assert p.chiamate == [] and getattr(p.voci["1"], cambiato) == "di@altri.it"


def test_se_nessuno_l_ha_toccata_si_salva_e_parte():
    lunga = "x" * 600   # oltre il limite di Campi: si deve poter accorciare
    p = _app([_voce("1", oggetto=lunga), _voce("2", oggetto="Prima\nseconda", modificabili=["corpo"])])
    letto = {"oggetto": lunga, "corpo": "Testo", "email": "a@b.it", "cc": ""}
    assert p.client.patch("/api/posta/1", json={"oggetto": "Corto", "letto": letto}).status_code == 200
    assert p.chiamate == [("modifica", "1", {"oggetto": "Corto"})]
    r = p.client.post("/api/posta/2/approva", json={
        "campi": {"corpo": "Mio"}, "letto": {**letto, "oggetto": "Prima\nseconda"}})
    assert r.status_code == 200 and p.chiamate[-1] == ("approva", "2", None, "Mio")


def test_in_massa_ogni_email_parte_col_suo_testo():
    p = _app([_voce("1"), _voce("2")])
    r = p.client.post("/api/posta/insieme", json={
        "ids": ["1", "2"], "azione": "approva", "campi": {"1": {"corpo": "Corretto"}, "9": {"corpo": "x"}}})
    assert r.json() == {"fatte": 2, "fallite": []}
    assert [c for c in p.chiamate if c[0] == "approva"] == [
        ("approva", "1", None, "Corretto"), ("approva", "2", None, "Testo")]


def test_in_massa_una_partita_ma_non_a_tutti_e_fatta_e_segnalata():
    p = _app([_voce()], approva=lambda id, nome, invia, cambia: cambia(
        id, stato="inviata", errore="Non consegnata a x@y.it"))
    r = p.client.post("/api/posta/insieme", json={"ids": ["1"], "azione": "approva"})
    assert r.json() == {"fatte": 1, "fallite": [{"id": "1", "errore": "Non consegnata a x@y.it"}]}


def test_chi_trova_un_invio_in_corso_non_aspetta_per_sempre(monkeypatch):
    monkeypatch.setattr(posta, "ATTESA", 0.1)
    dentro, libera = threading.Event(), threading.Event()

    def bloccata(id, nome, invia, cambia):
        dentro.set()
        libera.wait(5)
        invia(id, nome)

    p = _app([_voce(str(i)) for i in range(40)], approva=bloccata)
    prima = threading.Thread(target=lambda: p.client.post("/api/posta/0/approva"))
    prima.start()
    assert dentro.wait(5)
    try:
        for r in (p.client.post("/api/posta/1/scarta"), p.client.patch("/api/posta/1", json={"corpo": "x"})):
            assert r.status_code == 409 and "invio è in corso" in r.json()["detail"]
        inizio = time.monotonic()
        r = p.client.post("/api/posta/insieme", json={"ids": [str(i) for i in range(1, 40)], "azione": "scarta"})
        assert time.monotonic() - inizio < 1.5   # un'attesa sola, non una per email
        assert r.json()["fatte"] == 0 and len(r.json()["fallite"]) == 39
    finally:
        libera.set()
        prima.join(5)
    assert p.client.post("/api/posta/1/scarta").status_code == 200


def test_una_inviata_non_ha_azioni_nemmeno_se_l_app_le_dice():
    p = _app([_voce(stato="inviata", azioni=["approva", "scarta"])])
    assert p.client.get("/api/posta/1").json()["azioni"] == []
    assert p.client.post("/api/posta/1/approva").status_code == 409 and p.chiamate == []


def test_niente_a_capo_in_oggetto_e_indirizzi():
    p = _app([_voce()])
    p.client.patch("/api/posta/1", json={"oggetto": "Ciao\r\nBcc: z@z.it", "cc": "a@b.it\0", "corpo": "a\nb"})
    assert p.chiamate == [("modifica", "1", {"oggetto": "Ciao Bcc: z@z.it", "cc": "a@b.it ", "corpo": "a\nb"})]


def test_una_bozza_che_ha_gia_un_a_capo_nell_oggetto_si_approva():
    campi = {"campi": {"oggetto": "Prima\nseconda"}}
    p = _app([_voce("1", oggetto="Prima\nseconda"), _voce("2", oggetto="Prima\nseconda", modificabili=[])])
    assert p.client.post("/api/posta/1/approva", json=campi).status_code == 200
    assert p.voci["1"].oggetto == "Prima seconda"   # si salva pulita
    assert p.client.post("/api/posta/2/approva", json=campi).status_code == 200


def test_limiti_e_link():
    p = _app([_voce()])
    assert p.client.get("/api/posta", params={"cerca": "x" * 201}).status_code == 422
    assert p.client.post("/api/posta/1/scarta", json={"motivo": "x" * 1001}).status_code == 422
    assert p.client.post("/api/posta/insieme",
                         json={"ids": ["1"] * 501, "azione": "scarta"}).status_code == 422
    assert p.client.get("/api/posta/9").status_code == 404
    assert Dettaglio(nome="Sito", valore="x", url="javascript:alert(1)").url is None
    assert Dettaglio(nome="Sito", valore="x", url="https://b.it").url == "https://b.it"


@pytest.mark.parametrize("stato, attese", [
    ("rimandata", ["ripristina", "scarta"]), ("errore", ["ripristina"]),
    ("scartata", ["ripristina"]), ("inviata", [])])
def test_cosa_si_puo_fare_in_ogni_stato(stato, attese):
    assert _app([_voce(stato=stato)]).client.get("/api/posta/1").json()["azioni"] == attese
