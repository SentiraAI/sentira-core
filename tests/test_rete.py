"""rete.crea_client: si contatta l'IP controllato, col nome originale. Server locali veri."""

import datetime
import ssl
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from sentira_core import rete


class _Gestore(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive: la connessione sarebbe riusabile

    def do_GET(self):
        corpo = self.headers["host"].encode()
        self.send_response(302 if self.path == "/a/inizio" else 200)
        if self.path == "/a/inizio":
            self.send_header("location", "fine")
        self.send_header("content-length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def log_message(self, *a):
        pass


@pytest.fixture
def servi():
    aperti = []

    def _servi(contesto=None):
        server = ThreadingHTTPServer(("127.0.0.1", 0), _Gestore)
        server.daemon_threads = True
        if contesto:
            server.socket = contesto.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
        aperti.append(server)
        return server.server_port
    yield _servi
    for server in aperti:
        server.shutdown()
        server.server_close()


def _risolve(monkeypatch, *risposte):
    """getaddrinfo finto: una risposta per chiamata. Restituisce gli host chiesti."""
    chiesti, coda = [], list(risposte)

    def finto(host, porta, *a, **k):
        chiesti.append(host)
        return [(2, 1, 6, "", (coda.pop(0), porta))]
    monkeypatch.setattr(rete.socket, "getaddrinfo", finto)
    return chiesti


def _connessioni(monkeypatch):
    viste = []

    def finta(indirizzo, *a, **k):
        viste.append(indirizzo)
        raise OSError("nessuna rete nei test")
    monkeypatch.setattr(rete.socket, "create_connection", finta)
    return viste


def test_si_controlla_lo_stesso_nome_che_si_contatta(monkeypatch):
    """IDNA 2003 fa di `faß` `fass`, un altro dominio: httpx usa IDNA 2008."""
    chiesti = _risolve(monkeypatch, "8.8.8.8")
    assert rete.controlla("https://faß.example/") == ["8.8.8.8"]
    assert chiesti == ["xn--fa-hia.example"]


def test_url_malformato_e_valueerror():
    for url in ("http://[::1", "http://x.it:porta/"):
        with pytest.raises(ValueError):
            rete.controlla(url)
        with pytest.raises(ValueError):
            rete.scarica(url)


def test_solo_le_porte_web(monkeypatch):
    """L'IP pubblico del nostro server è «pubblico»: Coolify sulla 8000 no."""
    monkeypatch.setattr(rete.socket, "getaddrinfo",
                        lambda host, porta, *a, **k: [(2, 1, 6, "", ("8.8.8.8", porta))])
    for url in ("http://x.example:80/", "https://x.example:443/", "http://x.example:443/"):
        assert rete.controlla(url) == ["8.8.8.8"]
    with pytest.raises(ValueError, match="porta non ammessa"):
        rete.controlla("http://x.example:8000/")
    viste = []

    def risponde(self, req):
        viste.append(req.url.port)
        return httpx.Response(302, headers={"location": "http://x.example:8000/"})
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", risponde)
    with pytest.raises(ValueError, match="porta non ammessa"):
        rete.scarica("http://x.example/")
    with rete.crea_client(follow_redirects=True) as client, \
            pytest.raises(ValueError, match="porta non ammessa"):
        client.get("http://x.example/")
    assert viste == [None, None]  # il secondo hop non parte


def test_dns_rebinding_si_connette_all_ip_verificato(monkeypatch):
    _risolve(monkeypatch, "8.8.8.8", "127.0.0.1")
    viste = _connessioni(monkeypatch)
    with rete.crea_client() as client:
        with pytest.raises(httpx.ConnectError):
            client.get("http://rebind.example/")
        with pytest.raises(ValueError, match="non pubblica"):
            client.get("http://rebind.example/")
    assert viste == [("8.8.8.8", 80)]


def test_redirect_relativo_parte_dal_nome_non_dall_ip(monkeypatch, servi):
    # ::1 per primo: nessuno ascolta lì, si prova l'IP dopo
    monkeypatch.setattr(rete, "controlla", lambda url: ["::1", "127.0.0.1"])
    base = f"http://sito.example:{servi()}/a"
    p = rete.scarica(f"{base}/inizio")
    assert p.url == f"{base}/fine"
    assert p.testo == base.split("/")[2]  # l'header Host
    with rete.crea_client(follow_redirects=True) as client:
        assert str(client.get(f"{base}/inizio").url) == f"{base}/fine"


def test_tls_verificato_sul_nome_anche_a_parita_di_ip(monkeypatch, servi, tmp_path):
    chiave = ec.generate_private_key(ec.SECP256R1())
    nome = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "prova")])
    adesso = datetime.datetime.now(datetime.timezone.utc)
    giorno = datetime.timedelta(days=1)
    cert = (x509.CertificateBuilder().subject_name(nome).issuer_name(nome)
            .public_key(chiave.public_key()).serial_number(1)
            .not_valid_before(adesso - giorno).not_valid_after(adesso + giorno)
            .add_extension(x509.SubjectAlternativeName([x509.DNSName("a.example")]), False)
            .sign(chiave, hashes.SHA256()))
    pem = tmp_path / "cert.pem"
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM) + chiave.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    lato_server = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    lato_server.load_cert_chain(pem)
    porta = servi(lato_server)
    monkeypatch.setattr(rete, "controlla", lambda url: ["127.0.0.1"])
    with rete.crea_client(verify=ssl.create_default_context(cafile=pem)) as client:
        assert client.get(f"https://a.example:{porta}/").text == f"a.example:{porta}"
        # stesso IP, altro nome: riusando la connessione di `a` passerebbe
        with pytest.raises(httpx.ConnectError, match="(?i)certificate"):
            client.get(f"https://b.example:{porta}/")
