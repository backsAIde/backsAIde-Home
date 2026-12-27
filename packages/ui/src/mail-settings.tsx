import type { MailAccount, MailServer } from '@backsaide/service';
import { useEffect, useRef, useState } from 'preact/hooks';
import { call, CallError, errorText } from './bridge.js';
import { Icon } from './icons.js';
import { mail } from './mail-store.js';
import { Row, Seg } from './parts.js';
import { store } from './store.js';

const EMPTY: MailAccount = { id: '', label: '', address: '', sender: '', user: '', signature: '', imap: { host: '', port: 993, security: 'tls' }, smtp: { host: '', port: 465, security: 'tls' } };

export function MailSettings() {
  const [open, setOpen] = useState<MailAccount | null>(mail.accounts.length === 0 ? EMPTY : null);
  const remove = (a: MailAccount): void =>
    store.run(async () => {
      const yes = await store.ask({ title: `„${a.label}“ entfernen?`, text: 'Das Postfach verschwindet nur aus backsAIde Home, mit dem gespeicherten Passwort. Beim Anbieter bleibt alles, wie es ist.', ok: 'Entfernen' });
      if (yes === null) return;
      await call('mailRemove', a.id);
      await mail.know();
      if (open?.id === a.id) setOpen(null);
    });
  return (
    <>
      <p>backsAIde Home holt deine E-Mails direkt von deinem Anbieter und schickt sie direkt über ihn, immer verschlüsselt. Solange das Programm offen ist, sieht es alle fünf Minuten nach neuen.</p>
      <div class="rows">
        {mail.accounts.map((a) => (
          <Row icon="mail" name={a.label} text={a.label === a.address ? a.imap.host : a.address} on={open?.id === a.id}>
            <button type="button" class="btn line" onClick={() => setOpen(open?.id === a.id ? null : a)}>Bearbeiten</button>
            <button type="button" class="btn line" onClick={() => remove(a)}>Entfernen</button>
          </Row>
        ))}
        {(mail.accounts.length > 0) && <Row icon="plus" name="Weiteres Postfach"><button type="button" class="btn line" onClick={() => setOpen(EMPTY)}>Hinzufügen</button></Row>}
      </div>
      {open && <Form key={open.id || 'neu'} a={open} done={() => setOpen(null)} />}
    </>
  );
}

function Form({ a: given, done }: { a: MailAccount; done: () => void }) {
  const [a, set] = useState(given);
  const [password, setPassword] = useState('');
  const [hint, setHint] = useState('');
  const [servers, setServers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const asked = useRef(given.address);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.scrollIntoView({ block: 'nearest' }), []);
  const put = (p: Partial<MailAccount>): void => set((x) => ({ ...x, ...p }));

  /** Fills in the servers as soon as the address is known. */
  const look = async (): Promise<MailAccount> => {
    const address = a.address.trim();
    if (address === asked.current || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return a;
    asked.current = address;
    const p = await call('mailProvider', address);
    const next = { ...a, address, imap: p.imap, smtp: p.smtp };
    set(next);
    setHint(p.hint);
    setServers(!p.known);
    return next;
  };
  const save = async (): Promise<void> => {
    setProblem('');
    setBusy(true);
    try {
      const now = await look();
      const id = await call('mailSave', now, password === '' ? null : password);
      setPassword('');
      await mail.know();
      if (!given.id || id === mail.account) await mail.use(id);
      store.say(given.id ? 'Das Postfach ist gespeichert.' : 'Die Anmeldung hat geklappt. Das Postfach ist da.', given.id ? undefined : { name: 'E-Mails ansehen', run: () => store.showMail() });
      done();
    } catch (e) {
      setProblem(errorText(e));
      setServers((s) => s || (e instanceof CallError && e.code !== 'mail_login'));
    } finally {
      setBusy(false);
    }
  };
  const line = (label: string, value: string, change: (v: string) => void, more: Record<string, unknown> = {}) => (
    <label class="fld"><span>{label}</span><input class="in wide" value={value} spellcheck={false} autocomplete="off" onInput={(e) => change(e.currentTarget.value)} {...more} /></label>
  );
  const server = (label: string, s: MailServer, change: (s: MailServer) => void) => (
    <div class="srv">
      {line(label, s.host, (host) => change({ ...s, host }))}
      {line('Port', String(s.port || ''), (v) => change({ ...s, port: Number(v.replace(/\D/g, '').slice(0, 5)) }), { inputMode: 'numeric' })}
      <Seg label={`Verschlüsselung ${label}`} value={s.security} items={[{ id: 'tls', name: 'SSL/TLS' }, { id: 'starttls', name: 'STARTTLS' }]} set={(security) => change({ ...s, security })} />
    </div>
  );
  return (
    <form class="box" ref={form} onSubmit={(e) => (e.preventDefault(), store.run(save))}>
      {line('E-Mail-Adresse', a.address, (address) => put({ address }), { type: 'email', onBlur: () => store.run(look), ...(given.id ? {} : { placeholder: 'name@anbieter.de' }) })}
      {hint && <p class="note-s">{hint}</p>}
      {line(given.id ? 'Passwort (leer lassen, wenn es gleich bleibt)' : 'Passwort', password, setPassword, { type: 'password', autocomplete: 'new-password' })}
      {line('Dein Name, wie ihn andere sehen', a.sender, (sender) => put({ sender }))}
      {line('Name des Postfachs hier im Programm', a.label, (label) => put({ label }), { placeholder: 'zum Beispiel Privat' })}
      <label class="fld"><span>Signatur unter deinen E-Mails</span><textarea class="in wide sig" rows={3} value={a.signature} onInput={(e) => put({ signature: e.currentTarget.value })} /></label>
      <button type="button" class="sth" aria-expanded={servers} onClick={() => setServers(!servers)}><Icon n="down" small />Server und Benutzername</button>
      {servers && (
        <>
          {server('Posteingang (IMAP)', a.imap, (imap) => put({ imap }))}
          {server('Postausgang (SMTP)', a.smtp, (smtp) => put({ smtp }))}
          {line('Benutzername (leer: die Adresse)', a.user, (user) => put({ user }))}
        </>
      )}
      <p class="note-s">Das Passwort wird mit deinem Windows-Konto verschlüsselt auf diesem Rechner abgelegt und nur an diesen Anbieter gesendet.</p>
      {problem && <p class="bad" role="alert">{problem}</p>}
      <div class="df">
        <button type="button" class="btn line" onClick={done}>Abbrechen</button>
        <button type="submit" class="btn pri" disabled={busy || !a.address.trim() || (!given.id && !password)}>{busy ? 'Meldet sich an …' : 'Anmelden und speichern'}</button>
      </div>
    </form>
  );
}
