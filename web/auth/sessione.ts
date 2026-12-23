/** Cosa dice il server della sessione. Al login va solo chi risulta fuori: una rete
 *  che cade, un 502 o una richiesta interrotta da un ricaricamento non dicono niente
 *  sul cookie, e sono "errore". */
export async function esitoSessione(richiesta: Promise<Response>): Promise<"dentro" | "fuori" | "errore"> {
  try {
    const res = await richiesta;
    if (res.status === 401) return "fuori";
    const autenticato = res.ok ? (await res.json())?.autenticato : undefined;
    return autenticato === true ? "dentro" : autenticato === false ? "fuori" : "errore";
  } catch {
    return "errore";
  }
}
