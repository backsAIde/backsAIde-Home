import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { size } from './format.js';
import { Icon } from './icons.js';
import { suggestions, type Letter } from './letter.js';
import { mail } from './mail-store.js';
import { Menu } from './parts.js';
import { store } from './store.js';

/** Above this the service spreads the attachments over several mails. */
const ONE_MAIL = 14 * 1024 * 1024;

function People({ id, name, value, set, first }: { id: string; name: string; value: string; set: (v: string) => void; first?: boolean }) {
  const list = suggestions(value, mail.people);
  return (
    <div class="wl2">
      <label for={id}>{name}</label>
      <input id={id} value={value} list={`${id}-list`} {...(first ? { 'data-first': true } : {})} autocomplete="off" spellcheck={false} disabled={mail.sending} onInput={(e) => set(e.currentTarget.value)} />
      <datalist id={`${id}-list`}>{list.map((x) => <option value={x} />)}</datalist>
    </div>
  );
}

/** The mail being written. It leaves the computer only through „Senden“ or as a draft. */
export function Write({ l }: { l: Letter }) {
  const [copies, setCopies] = useState(l.cc !== '' || l.bcc !== '');
  const [over, setOver] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // An answer has its recipient: the cursor goes above the old text.
    if (l.to) {
      text.current?.focus();
      text.current?.setSelectionRange(0, 0);
      text.current?.scrollTo(0, 0);
    } else box.current?.querySelector<HTMLElement>('[data-first]')?.focus();
  }, [l]);
  useEffect(() => {
    if (l.cc || l.bcc) setCopies(true);
  }, [l]);
  const from = mail.accounts.find((a) => a.id === l.account);
  const total = l.files.reduce((n, f) => n + f.size, 0);
  const send = (): void => store.run(() => mail.send());
  const files = (list: FileList | undefined): File[] => [...(list ?? [])];
  return (
    <div
      class={over ? 'mr over' : 'mr'}
      ref={box}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        send();
      }}
      onPaste={(e) => {
        const f = files(e.clipboardData?.files);
        // Office puts a picture beside the text; the text is what was meant.
        if (f.length === 0 || e.clipboardData?.types.includes('text/plain')) return;
        e.preventDefault();
        store.run(() => mail.addDropped(f));
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const f = files(e.dataTransfer?.files);
        if (f.length === 0) return;
        e.preventDefault();
        store.run(() => mail.addDropped(f));
      }}
    >
      <div class="mt">
        <button type="button" class="btn line" title="Zurück; die E-Mail bleibt angefangen" onClick={() => ((mail.writing = false), l.changed ? store.bump() : store.run(() => mail.discard()))}><Icon n="left" small />Zu den E-Mails</button>
        <i class="dv" />
        <button type="button" class="btn pri" title="Senden (Strg Enter)" disabled={mail.sending} onClick={send}><Icon n="send" small />{mail.sending ? 'Wird gesendet …' : 'Senden'}</button>
        <Menu cls="btn" label="Anhängen" items={[
          { name: 'Datei von diesem Rechner', icon: 'hdd', run: () => store.run(() => mail.addFromDisk()) },
          { name: 'Aus den Notizen', icon: 'files', run: () => store.run(() => mail.addFromNotes()) },
        ]}><Icon n="clip" small />Anhängen<Icon n="down" small /></Menu>
        <button type="button" class="btn" disabled={mail.sending} onClick={() => store.run(() => mail.saveDraft())}><Icon n="files" small />Als Entwurf ablegen</button>
        <button type="button" class="btn" disabled={mail.sending} onClick={() => store.run(() => mail.discard())}><Icon n="bin" small />Verwerfen</button>
      </div>
      <div class="wh">
        {mail.accounts.length > 1 && (
          <div class="wl2"><span>Von</span>
            <Menu cls="btn" label="Absender" items={mail.accounts.map((a) => ({ name: `${a.label}, ${a.address}`, on: a.id === l.account, run: () => mail.edit({ account: a.id, draft: a.id === l.account ? l.draft : null, answers: a.id === l.account ? l.answers : null }) }))}>{from?.address}<Icon n="down" small /></Menu>
          </div>
        )}
        <People id="mail-to" name="An" value={l.to} first set={(to) => mail.edit({ to })} />
        {!copies && <button type="button" class="lk more" onClick={() => setCopies(true)}>Kopie, Blindkopie</button>}
        {copies && <People id="mail-cc" name="Kopie" value={l.cc} set={(cc) => mail.edit({ cc })} />}
        {copies && <People id="mail-bcc" name="Blindkopie" value={l.bcc} set={(bcc) => mail.edit({ bcc })} />}
        <div class="wl2"><label for="mail-subject">Betreff</label><input id="mail-subject" value={l.subject} maxLength={900} disabled={mail.sending} onInput={(e) => mail.edit({ subject: e.currentTarget.value })} /></div>
        {l.files.length > 0 && (
          <div class="mf">
            {l.files.map((f) => <span class="filechip"><Icon n="clip" small /><span>{f.name}</span><small>{size(f.size)}</small><button type="button" class="btn ic" aria-label={`„${f.name}“ entfernen`} disabled={mail.sending} onClick={() => mail.remove(f.token)}><Icon n="x" small /></button></span>)}
            {total > ONE_MAIL && <span class="muted">Zusammen {size(total)}. Das geht auf mehrere E-Mails verteilt hinaus.</span>}
          </div>
        )}
      </div>
      <textarea class="mw txt" ref={text} aria-label="Text der E-Mail" value={l.text} disabled={mail.sending} onInput={(e) => mail.edit({ text: e.currentTarget.value })} />
    </div>
  );
}
