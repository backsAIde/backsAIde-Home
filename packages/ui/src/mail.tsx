import type { MailItem, MailMessage } from '@backsaide/service';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { fileUrl } from './bridge.js';
import type { Command } from './commands.js';
import { LINK, many, num, size, stamp, when } from './format.js';
import { Icon, type IconName } from './icons.js';
import { peopleLine, personName } from './letter.js';
import { mail } from './mail-store.js';
import { Menu, type Item } from './parts.js';
import { store } from './store.js';
import { Write } from './write.js';

const doing = (fn: () => Promise<unknown>) => (): void => store.run(fn);

/** What can be done with the mail that is open, for the search and the shortcuts. */
export function actionsOnMail(): Command[] {
  const m = store.mail && !mail.writing ? mail.open?.m : null;
  if (!m) return [];
  return [
    { name: 'Antworten', words: 'mail zurückschreiben', icon: 'reply', keys: 'Strg R', run: doing(() => mail.answer(false)) },
    { name: 'Allen antworten', words: 'mail', icon: 'replyall', keys: 'Strg Umschalt R', run: doing(() => mail.answer(true)) },
    { name: 'E-Mail weiterleiten', words: 'schicken', icon: 'forward', run: doing(() => mail.forward()) },
    { name: 'E-Mail als Notiz ablegen', words: 'speichern übernehmen', icon: 'files', run: doing(() => mail.keep()) },
    { name: 'E-Mail drucken oder als PDF speichern', words: 'papier', icon: 'print', keys: 'Strg P', run: () => window.print() },
  ];
}

/** The mailboxes take the whole main area: first the list, then one mail, or the one being written. */
export function MailView() {
  if (mail.writing && mail.letter) return <Write l={mail.letter} />;
  if (mail.accounts.length === 0) return <None />;
  return mail.open ? <Reader /> : <List />;
}

const None = () => (
  <div class="page none">
    <h2>Deine E-Mails in backsAIde Home</h2>
    <p class="lead">Richte einmal dein Postfach ein, zum Beispiel von GMX, WEB.DE, AOL, T-Online oder Gmail. Danach liest und schreibst du hier, und eine wichtige E-Mail wird mit einem Klick zur Notiz.</p>
    <button type="button" class="btn pri" onClick={() => store.show({ t: 'settings', at: 'email' })}>Postfach einrichten</button>
  </div>
);

/** An unsent letter waits while the person looks at something else. */
const Waiting = () =>
  mail.letter && (
    <button type="button" class="btn line" onClick={() => mail.show()}><Icon n="pen" small />Angefangene E-Mail</button>
  );

function List() {
  const [q, setQ] = useState(mail.query);
  const [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const { items, folders, folder } = mail;
  const n = mail.picked.size;
  const out = mail.place?.special === 'sent' || mail.place?.special === 'drafts';

  useLayoutEffect(() => setQ(mail.query), [mail.account, folder]);
  useEffect(() => {
    if (q.trim() === mail.query) return;
    // Every search goes to the provider, so it waits for a pause in typing.
    const t = setTimeout(() => store.run(() => mail.find(q)), 500);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setAt(-1), [folder, mail.query, mail.account]);
  useEffect(() => box.current?.querySelector(`[data-n="${at}"]`)?.scrollIntoView({ block: 'nearest' }), [at]);

  const toggle = (uid: number): void => {
    if (!mail.picked.delete(uid)) mail.picked.add(uid);
    store.bump();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.isComposing || !items || (e.target instanceof Element && e.target.closest('.menu'))) return;
    const typing = e.target instanceof HTMLInputElement;
    const hit = items[at];
    if (e.key === 'ArrowDown') setAt(Math.min(items.length - 1, at + 1));
    else if (e.key === 'ArrowUp') setAt(Math.max(0, at - 1));
    else if (e.key === 'Enter' && typing) {
      if (q.trim() !== mail.query) store.run(() => mail.find(q));
      else if (hit) store.run(() => mail.read(hit.uid));
    } else if (e.key === 'Delete' && !typing && (n > 0 || hit)) store.run(() => mail.trash(n > 0 ? mail.chosen : hit ? [hit.uid] : []));
    else if (e.key === 'Escape' && (q || n > 0)) {
      if (n > 0) mail.picked.clear();
      else setQ('');
      store.bump();
    } else return;
    e.preventDefault();
  };
  const all = items !== null && items.length > 0 && n === items.length;

  return (
    <div class="ov mails" onKeyDown={key}>
      <div class="dh2">
        <label class="si">
          <Icon n="search" />
          <input value={q} placeholder={`In „${mail.place?.name ?? 'Posteingang'}“ suchen`} aria-label="E-Mails suchen" spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
          <span class="c" role="status">{mail.loading ? 'Lädt …' : items && many(mail.total, mail.query ? 'Treffer' : 'E-Mail', mail.query ? 'Treffer' : 'E-Mails')}</span>
          {q && <button type="button" class="btn ic" aria-label="Suche leeren" onClick={() => setQ('')}><Icon n="x" small /></button>}
        </label>
        <Waiting />
        <button type="button" class="btn line" onClick={doing(() => mail.write())}><Icon n="pen" small />Neue E-Mail</button>
        <button type="button" class="btn ic" aria-label="Nach neuen E-Mails sehen" title="Nach neuen E-Mails sehen" disabled={mail.loading} onClick={doing(() => mail.load(true))}><Icon n="again" /></button>
      </div>
      <div class="fl">
        <div class="fs">
          {mail.accounts.length > 1 && (
            <>
              <Menu cls="fc" label="Postfach wechseln" items={mail.accounts.map((a) => ({ name: `${a.label}${mail.unread[a.id] ? ` (${num(mail.unread[a.id] ?? 0)})` : ''}`, on: a.id === mail.account, run: doing(() => mail.use(a.id)) }))}>
                <Icon n="mail" small />{mail.current?.label}<Icon n="down" small />
              </Menu>
              <i class="dv" />
            </>
          )}
          {folders.map((f) => <button type="button" class={f.path === folder ? 'fc on' : 'fc'} aria-current={f.path === folder} onClick={doing(() => mail.go(f.path))}>{f.name}{f.unread > 0 && <b>{num(f.unread)}</b>}</button>)}
        </div>
        {n > 0 && (
          <div class="r">
            <span class="muted">{num(n)} ausgewählt</span>
            <button type="button" class="fc" onClick={doing(() => mail.mark(mail.chosen, { seen: true }))}>Gelesen</button>
            <button type="button" class="fc" onClick={doing(() => mail.mark(mail.chosen, { seen: false }))}>Ungelesen</button>
            <button type="button" class="fc" onClick={doing(() => mail.moveAsk(mail.chosen))}><Icon n="folder" small />Verschieben</button>
            <button type="button" class="fc" onClick={doing(() => mail.trash(mail.chosen))}><Icon n="bin" small />Löschen</button>
          </div>
        )}
        {items !== null && items.length > 0 && (
          <div class="r"><button type="button" class="fc" onClick={() => (all ? mail.picked.clear() : items.forEach((i) => mail.picked.add(i.uid)), store.bump())}>{all ? 'Keine auswählen' : 'Alle auswählen'}</button></div>
        )}
      </div>
      <div
        class="res"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 600 && items && items.length < mail.total) store.run(() => mail.more());
        }}
      >
        {mail.problem && (
          <p class="empty warn"><Icon n="warn" small />{mail.problem} <button type="button" class="btn line" onClick={doing(() => mail.load())}>Noch einmal</button> <button type="button" class="btn line" onClick={() => store.show({ t: 'settings', at: 'email' })}>Postfach prüfen</button></p>
        )}
        <div class="gridl">{items?.map((i, x) => <Line i={i} n={x} on={x === at} out={out} toggle={toggle} />)}</div>
        {!items && !mail.problem && <p class="empty">E-Mails werden geholt …</p>}
        {items?.length === 0 && !mail.loading && !mail.problem && <p class="empty">{mail.query ? 'Keine E-Mail gefunden.' : 'Hier liegt keine E-Mail.'}</p>}
        {items && items.length > 0 && items.length < mail.total && <p class="empty">{mail.loading ? 'Ältere werden geholt …' : <button type="button" class="btn line" onClick={doing(() => mail.more())}>Ältere holen</button>}</p>}
      </div>
    </div>
  );
}

function Line({ i, n, on, out, toggle }: { i: MailItem; n: number; on: boolean; out: boolean; toggle: (uid: number) => void }) {
  const picked = mail.picked.has(i.uid);
  const subject = i.subject || 'Ohne Betreff';
  const who = out ? (i.to.length > 0 ? `An ${i.to.map(personName).join(', ')}` : 'Ohne Empfänger') : personName(i.from);
  return (
    <div class={`ml${i.seen ? '' : ' new'}${on || picked ? ' on' : ''}`} data-n={n}>
      <button type="button" role="checkbox" aria-checked={picked} aria-label={`„${subject}“ auswählen`} class={picked ? 'cb on' : 'cb'} onClick={() => toggle(i.uid)}>{picked && <Icon n="check" />}</button>
      <button type="button" class={i.flagged ? 'btn ic star on' : 'btn ic star'} aria-pressed={i.flagged} aria-label="Stern" title="Stern" onClick={doing(() => mail.mark([i.uid], { flagged: !i.flagged }))}><Icon n="star" small /></button>
      <button type="button" class="go" onClick={doing(() => mail.read(i.uid))}>
        <b title={i.from.address}>{who}</b>
        <span>{subject}</span>
        <span class="x">{i.answered && <Icon n="reply" small />}{i.files && <Icon n="clip" small />}</span>
        <span class="m">{i.date === null ? '' : when(i.date)}</span>
      </button>
    </div>
  );
}

const Tool = ({ icon, name, keys, run }: { icon: IconName; name: string; keys?: string; run: () => void }) => (
  <button type="button" class="btn" title={keys ? `${name} (${keys})` : name} onClick={run}><Icon n={icon} small />{name}</button>
);

function Reader() {
  const o = mail.open;
  const m = o?.m ?? null;
  const item = mail.items?.find((x) => x.uid === o?.uid);
  const older = mail.neighbour(1);
  const newer = mail.neighbour(-1);
  const more: (Item | null)[] = m
    ? [
        { name: 'Als ungelesen markieren', icon: 'mail', run: doing(async () => (await mail.mark(mail.chosen, { seen: false }), mail.back())) },
        { name: item?.flagged ? 'Stern entfernen' : 'Mit Stern markieren', icon: 'star', run: doing(() => mail.mark(mail.chosen, { flagged: !item?.flagged })) },
        { name: 'Verschieben', icon: 'folder', run: doing(() => mail.moveAsk(mail.chosen)) },
        null,
        ...(m.view ? [{ name: mail.plain ? 'Gestaltet anzeigen' : 'Nur Text anzeigen', icon: 'text' as const, run: () => ((mail.plain = !mail.plain), store.bump()) }] : []),
        { name: 'Drucken oder als PDF speichern', icon: 'print', keys: 'Strg P', run: () => window.print() },
      ]
    : [];
  return (
    <div class="mr">
      <div class="mt">
        <button type="button" class="btn line" title="Zurück zur Liste (Esc)" onClick={() => mail.back()}><Icon n="left" small />{mail.place?.name ?? 'Zurück'}</button>
        {m && (
          <>
            <i class="dv" />
            <Tool icon="reply" name="Antworten" keys="Strg R" run={doing(() => mail.answer(false))} />
            {m.to.length + m.cc.length > 1 && <Tool icon="replyall" name="Allen antworten" keys="Strg Umschalt R" run={doing(() => mail.answer(true))} />}
            <Tool icon="forward" name="Weiterleiten" run={doing(() => mail.forward())} />
            <Tool icon="files" name="Als Notiz" run={doing(() => mail.keep())} />
            <Tool icon="bin" name="Löschen" keys="Entf" run={doing(() => mail.trash(mail.chosen))} />
            <Menu label="Mehr" cls="btn ic" items={more}><Icon n="more" /></Menu>
          </>
        )}
        <span class="sp" />
        <Waiting />
        <button type="button" class="btn ic" aria-label="Neuere E-Mail" title="Neuere E-Mail" disabled={newer === null} onClick={doing(async () => newer !== null && mail.read(newer))}><Icon n="up" /></button>
        <button type="button" class="btn ic" aria-label="Ältere E-Mail" title="Ältere E-Mail" disabled={older === null} onClick={doing(async () => older !== null && mail.read(older))}><Icon n="down" /></button>
      </div>
      {o?.problem && <p class="empty warn"><Icon n="warn" small />{o.problem}</p>}
      {!m && !o?.problem && <p class="empty">Die E-Mail wird geholt …</p>}
      {m && <Letter key={`${m.folder} ${m.uid}`} m={m} />}
    </div>
  );
}

function Letter({ m }: { m: MailMessage }) {
  const [all, setAll] = useState(false);
  const formatted = m.view !== null && !mail.plain;
  const others = [...m.to, ...m.cc];
  return (
    <>
      <div class="mh">
        <h1>{m.subject || 'Ohne Betreff'}</h1>
        <dl class="pr">
          <div><dt>Von</dt><dd>{peopleLine(m.from) || 'Unbekannt'}</dd></div>
          {!all && others.length > 0 && <div><dt>An</dt><dd>{others.slice(0, 2).map(personName).join(', ')}{others.length > 2 && ` und ${others.length - 2} weitere`}</dd></div>}
          {all && m.to.length > 0 && <div><dt>An</dt><dd>{peopleLine(m.to)}</dd></div>}
          {all && m.cc.length > 0 && <div><dt>Kopie</dt><dd>{peopleLine(m.cc)}</dd></div>}
          {all && m.bcc.length > 0 && <div><dt>Blindkopie</dt><dd>{peopleLine(m.bcc)}</dd></div>}
          {all && m.replyTo.length > 0 && <div><dt>Antwort an</dt><dd>{peopleLine(m.replyTo)}</dd></div>}
          {m.date !== null && <div><dt>Am</dt><dd>{stamp(m.date)}</dd></div>}
          <button type="button" class="lk" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Weniger' : 'Alle Adressen'}</button>
        </dl>
        {m.files.length > 0 && (
          <div class="mf">
            {m.files.map((f) => (
              <Menu cls="filechip" title={f.name} items={[
                { name: 'Öffnen', icon: 'open', run: doing(() => mail.openFile(f.n)) },
                { name: 'Speichern unter …', icon: 'down', run: doing(() => mail.saveFile(f.n)) },
                { name: 'In die Notizen legen', icon: 'files', run: doing(() => mail.keepFile(f.n)) },
              ]}>
                <Icon n="clip" small /><span>{f.name}</span><small>{size(f.size)}</small>
              </Menu>
            ))}
          </div>
        )}
        {formatted && m.remote && !mail.pictures && (
          <div class="bar"><Icon n="image" small /><span>Bilder aus dem Internet sind nicht geladen. Beim Laden kann der Absender sehen, dass und wann du die E-Mail geöffnet hast.</span><button type="button" class="btn line" onClick={() => ((mail.pictures = true), store.bump())}>Bilder laden</button></div>
        )}
      </div>
      {formatted ? <iframe class="mw" key={String(mail.pictures)} title="Inhalt der E-Mail" sandbox="allow-popups" src={`${fileUrl('').replace('tresor/', 'mail/')}${m.view}${mail.pictures ? '?bilder=1' : ''}`} /> : <div class="mw txt" tabIndex={0}><Plain text={m.text} /></div>}
      {formatted && <div class="paper"><Plain text={m.text} /></div>}
    </>
  );
}

/** The text of a mail with its links. They open the way links of the formatted mail do. */
function Plain({ text }: { text: string }) {
  const out: preact.ComponentChildren[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    out.push(text.slice(at, m.index), <a class="wl" target="_blank" rel="noreferrer" href={m[0].includes('://') ? m[0] : `mailto:${m[0]}`}>{m[0]}</a>);
    at = m.index + m[0].length;
  }
  return <>{out}{text.slice(at)}{text.trim() === '' && <span class="muted">Diese E-Mail hat keinen Text.</span>}</>;
}
