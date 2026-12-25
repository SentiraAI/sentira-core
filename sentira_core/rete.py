"""Richieste HTTP verso URL che arrivano da fuori (banner, landing, link in una
email): solo verso indirizzi pubblici, ogni redirect controllato, corpo limitato.

Senza questo controllo un link che punta (o redirige) a 169.254.169.254, a
127.0.0.1 o alla rete dei container fa leggere al server ciò che non dovrebbe
(SSRF). Il controllo è per hop: un redirect intermedio verso la rete interna
viene fermato prima di partire, non solo scoperto all'arrivo. E la connessione va
all'IP controllato: un DNS che cambia risposta subito dopo (rebinding) non serve.
"""

import ipaddress
import socket
import zlib
from dataclasses import dataclass
from urllib.parse import urljoin

import httpx

UA = "Mozilla/5.0 (compatible; SentiraBot/1.0)"
# L'IP del nostro server è pubblico: sulle altre porte (Coolify, SSH) il firewall ferma
# chi arriva da fuori, non una richiesta che il server fa a se stesso.
PORTE = (80, 443)


def controlla(url: str) -> list[str]:
    """Gli IP di `url`, tutti pubblici, nell'ordine di getaddrinfo. ValueError se
    non è http(s), se la porta non è fra `PORTE` o se il suo host risolve, anche
    solo in parte, verso un indirizzo non pubblico (rete interna, loopback, metadata).

    Chi poi si connette per nome lo risolve di nuovo, e può finire altrove: per
    scaricare si usa `scarica` o `crea_client`, che vanno a questi IP."""
    try:
        u = httpx.URL(url)
    except httpx.InvalidURL as e:
        raise ValueError("destinazione HTTP non valida") from e
    if u.scheme not in ("http", "https") or not u.host or u.userinfo:
        raise ValueError("destinazione HTTP non valida")
    porta = u.port or (443 if u.scheme == "https" else 80)
    if porta not in PORTE:
        raise ValueError("porta non ammessa")
    try:
        # raw_host: il nome come lo codifica httpx (IDNA 2008). Python da solo usa
        # IDNA 2003, e per `faß` risolverebbe `fass`, il dominio di qualcun altro.
        indirizzi = [a[4][0] for a in socket.getaddrinfo(
            u.raw_host.decode("ascii"), porta, type=socket.SOCK_STREAM)]
    except OSError as e:
        raise ValueError("host non risolvibile") from e
    if not indirizzi or any(not ipaddress.ip_address(ip).is_global for ip in indirizzi):
        raise ValueError("destinazione non pubblica")
    return indirizzi


class _SoloPubblici(httpx.HTTPTransport):
    """Ogni richiesta va a un IP appena verificato, con Host e nome TLS originali."""

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        errore = None
        for ip in controlla(str(request.url)):
            # Una copia: da request.url httpx ricava response.url e i redirect relativi.
            verso_ip = httpx.Request(
                request.method, request.url.copy_with(host=ip), headers=request.headers,
                stream=request.stream,
                extensions={**request.extensions,
                            "sni_hostname": request.url.raw_host.decode("ascii")})
            try:
                return super().handle_request(verso_ip)
            except (httpx.ConnectError, httpx.ConnectTimeout) as e:
                errore = e  # niente è partito: si prova l'IP dopo (container senza IPv6)
        raise errore


def crea_client(*, verify=True, **opzioni) -> httpx.Client:
    """Un httpx.Client che raggiunge solo indirizzi pubblici, redirect compresi:
    ValueError al primo che non lo è. Accetta le opzioni di httpx.Client, tranne
    quelle che scavalcherebbero il controllo (transport, proxy, mounts, trust_env:
    TypeError). Quelle del trasporto (cert, limits, http1, http2) non hanno effetto."""
    # Nessuna connessione riusata: il pool le distingue per IP, e due nomi sullo
    # stesso IP si passerebbero una connessione TLS verificata per uno solo.
    trasporto = _SoloPubblici(verify=verify, limits=httpx.Limits(
        max_connections=100, max_keepalive_connections=0))
    return httpx.Client(transport=trasporto, proxy=None, mounts=None, trust_env=False, **opzioni)


@dataclass
class Scaricato:
    url: str          # dopo i redirect
    tipo: str         # content-type, senza parametri
    contenuto: bytes  # al massimo max_byte
    charset: str

    @property
    def testo(self) -> str:
        try:
            return self.contenuto.decode(self.charset, errors="replace")
        except LookupError:  # charset dichiarato che Python non conosce
            return self.contenuto.decode("utf-8", errors="replace")


def _corpo(risposta: httpx.Response, max_byte: int) -> bytes:
    """Il corpo, decompresso qui e mai oltre `max_byte`: httpx espande ogni pezzo
    per intero prima di darlo, e pochi KB ostili possono diventare gigabyte."""
    codifica = risposta.headers.get("content-encoding", "").strip().lower()
    if codifica not in ("", "identity", "gzip", "x-gzip", "deflate"):
        raise httpx.DecodingError(f"codifica non accettata: {codifica[:40]}", request=risposta.request)
    espandi = None if codifica in ("", "identity") else zlib.decompressobj(zlib.MAX_WBITS | 32)
    corpo = bytearray()
    try:
        for pezzo in risposta.iter_raw():
            corpo += espandi.decompress(pezzo, max_byte - len(corpo)) if espandi else pezzo
            if len(corpo) >= max_byte:
                break
    except zlib.error as e:
        raise httpx.DecodingError(str(e), request=risposta.request) from e
    return bytes(corpo[:max_byte])


def scarica(url: str, *, timeout: float = 15, max_byte: int = 5_000_000,
            user_agent: str = UA, max_redirect: int = 10) -> Scaricato:
    """Scarica `url` seguendo i redirect uno per uno, ognuno controllato.

    ValueError se una destinazione non è pubblica o i redirect sono troppi;
    httpx.HTTPError per rete, stati 4xx/5xx e corpi compressi male. Il corpo si
    ferma a `max_byte`, contati da decompresso: una pagina enorme, infinita o
    compressa apposta non riempie la memoria."""
    try:
        with crea_client(headers={"User-Agent": user_agent, "Accept-Encoding": "gzip"},
                         timeout=timeout) as client:
            for _ in range(max_redirect + 1):
                with client.stream("GET", url) as r:
                    if r.is_redirect and r.headers.get("location"):
                        url = urljoin(str(r.url), r.headers["location"])
                        continue
                    r.raise_for_status()
                    corpo = _corpo(r, max_byte)
                    return Scaricato(str(r.url),
                                     r.headers.get("content-type", "").split(";")[0].strip(),
                                     corpo, r.charset_encoding or "utf-8")
    except httpx.InvalidURL as e:
        raise ValueError("destinazione HTTP non valida") from e
    raise ValueError("troppi redirect")
