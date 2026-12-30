import { useState, useEffect, useMemo, useContext } from 'react';
import { Plus, Check, X, Ellipsis, Dice5, Target } from 'lucide-react';
import { challengePhotoUrl, challengeEntryPhotoUrl } from '../api.js';
import { randomChallenge } from '../challengeBank.js';
import { fmtRelTime } from '../lib/format.js';
import { CouplesContext, CouplesEditor } from '../teams.jsx';
import { appConfirm, ModuleSettingsDrawer, PhotoViewer } from '../ui.jsx';

// ============================================================
// Challenges — peer dares, decided by the group
// ============================================================
// Flow (non-secret 1:1): Punkte (group taps a fair value, majority → median)
// → Machen (the challenged player reports "geschafft", with photo if needed)
// → Urteil (group votes zählt / zählt nicht, majority decides). The automatic
// steps run server-side (backend/pb_hooks/challenge_flow.js). Secret dares are
// decided by their creator; group dares by their creator per participant.

const CH_POINTS = [1, 2, 3, 5, 8, 10];

const chMedian = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b); const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

function ProofPhoto({ url, thumb }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ch-photo" onClick={() => setOpen(true)}><img src={thumb} alt="Fotobeweis" loading="lazy" /></button>
      {open && <PhotoViewer src={url} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ChallengesView({ me, admin, members, challenges, votes = [], entries = [], onCreate, onResolve, onDelete, onVote, onPhoto, onEntryResolve, onEntryPhoto, onSetCouple, jump, onJumpDone }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const others = members.map(m => m.expand?.user).filter(u => u && u.id !== me.id);
  const nm = (id) => (id === me.id ? 'Du' : usersById[id]?.displayName || '?');
  const emo = (id) => usersById[id]?.emoji || '🍺';

  const [composeOpen, setComposeOpen] = useState(false);
  const [tab, setTab] = useState('active');
  const [highlightId, setHighlightId] = useState(null);
  const [manageId, setManageId] = useState(null);

  const entriesFor = (cid) => entries.filter(en => en.challenge === cid);
  const isMyEntry = (en) => en.user === me.id || en.partner === me.id;
  const groupResolved = (c) => { const es = entriesFor(c.id); return es.length > 0 && es.every(en => en.status === 'done' || en.status === 'failed'); };
  const isResolved = (c) => (c.group ? groupResolved(c) : (c.status === 'done' || c.status === 'failed'));
  const votesFor = (cid, phase) => votes.filter(v => v.challenge === cid && v.phase === phase);
  const myVote = (cid, phase) => votesFor(cid, phase).find(v => v.voter === me.id);
  const eligibleCount = Math.max(0, members.length - 1);
  const majority = Math.floor(eligibleCount / 2) + 1;
  const canManage = (c) => c.fromUser === me.id || admin;
  const canSee = (c) => !c.secret || c.fromUser === me.id || c.toUser === me.id || admin;
  const proposed = (c) => chMedian(votesFor(c.id, 'points').map(v => Number(v.points) || 0).filter(Boolean)) || Number(c.reward) || 0;

  // Deep link (push / bell / start card) → scroll to the card and flash it.
  useEffect(() => {
    if (!jump) return;
    const target = challenges.find(c => c.id === jump);
    if (target && isResolved(target)) setTab('done');
    const t = setTimeout(() => {
      document.getElementById(`chal-${jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightId(jump);
      setTimeout(() => setHighlightId(null), 2400);
    }, 150);
    onJumpDone?.();
    return () => clearTimeout(t);
  }, [jump]);

  const active = challenges.filter(c => !isResolved(c));
  const resolved = challenges.filter(isResolved);
  const needsMyVote = (c) => !c.group && !c.secret && c.toUser !== me.id
    && ((c.status === 'voting' && !myVote(c.id, 'points')) || (c.status === 'judging' && !myVote(c.id, 'done')));
  const isMine = (c) => (c.group
    ? entriesFor(c.id).some(en => isMyEntry(en) && (en.status || 'pending') !== 'done' && en.status !== 'failed')
    : c.toUser === me.id);
  const groupNeedsMe = (c) => c.group && canManage(c) && entriesFor(c.id).some(en => en.status === 'claimed');
  const secretNeedsMe = (c) => !c.group && c.secret && c.fromUser === me.id;
  const mine = active.filter(isMine);
  const toDo = active.filter(c => !isMine(c) && (needsMyVote(c) || groupNeedsMe(c) || secretNeedsMe(c)));
  const rest = active.filter(c => !mine.includes(c) && !toDo.includes(c));

  const pickPhoto = (handler) => (e) => { const f = e.target.files && e.target.files[0]; if (f) handler(f); e.target.value = ''; };
  const PhotoButtons = ({ onFile, label = 'Fotobeweis' }) => (
    <div className="ch-photo-btns">
      <label className="ch-btn secondary">📷 {label}
        <input type="file" accept="image/*" capture="environment" hidden onChange={pickPhoto(onFile)} />
      </label>
      <label className="ch-btn secondary">🖼️ Galerie
        <input type="file" accept="image/*" hidden onChange={pickPhoto(onFile)} />
      </label>
    </div>
  );
  const steps = (c) => {
    const order = ['voting', 'open', 'judging'];
    const idx = order.indexOf(c.status);
    return (
      <div className="ch-steps" aria-hidden="true">
        {['Punkte', 'Machen', 'Urteil'].map((l, i) => (
          <span key={l} className={`ch-step ${i < idx ? 'past' : ''} ${i === idx ? 'now' : ''}`}>{l}</span>
        ))}
      </div>
    );
  };

  const manageRow = (c) => (
    <div className="ch-manage">
      {!c.group && !isResolved(c) && <>
        <button onClick={() => { onResolve(c.id, { status: 'done' }); setManageId(null); }}>✓ Als geschafft werten</button>
        <button onClick={() => { onResolve(c.id, { status: 'failed' }); setManageId(null); }}>✗ Als gescheitert werten</button>
        {!c.secret && c.status !== 'voting' && <button onClick={() => { onResolve(c.id, { status: 'voting' }); setManageId(null); }}>↺ Zurück zur Punkte-Abstimmung</button>}
      </>}
      {!c.group && isResolved(c) && <button onClick={() => { onResolve(c.id, { status: c.secret ? 'open' : 'judging' }); setManageId(null); }}>↺ Wieder öffnen</button>}
      <button className="danger" onClick={() => { setManageId(null); onDelete(c.id); }}>Löschen</button>
    </div>
  );

  const renderSingle = (c) => {
    const pts = c.status === 'voting' ? proposed(c) : Number(c.reward) || 0;
    const visible = canSee(c);
    const amTarget = c.toUser === me.id;
    const ptsVotes = votesFor(c.id, 'points');
    const verdicts = votesFor(c.id, 'done');
    const yes = verdicts.filter(v => v.verdict === 'done').length;
    const no = verdicts.filter(v => v.verdict === 'failed').length;
    const needsPhoto = c.isPhoto && !c.photo;
    let body = null;

    if (c.status === 'done' || c.status === 'failed') {
      body = (
        <div className={`ch-result ${c.status}`}>
          {c.status === 'done' ? `✓ Geschafft · +${pts}` : `✗ Nicht geschafft${Number(c.penalty) ? ` · −${c.penalty}` : ''}`}
        </div>
      );
    } else if (c.secret) {
      body = c.fromUser === me.id || admin ? (
        <div className="ch-actions two">
          <button className="ch-btn good" onClick={() => onResolve(c.id, { status: 'done' })}><Check size={18} /> Geschafft</button>
          <button className="ch-btn bad" onClick={() => onResolve(c.id, { status: 'failed' })}><X size={18} /> Nicht geschafft</button>
        </div>
      ) : amTarget ? (
        <>
          {needsPhoto && <PhotoButtons onFile={(f) => onPhoto(c.id, f)} />}
          <div className="ch-wait">{nm(c.fromUser)} entscheidet, ob es zählt.</div>
        </>
      ) : <div className="ch-wait">Geheim zwischen {nm(c.fromUser)} und {nm(c.toUser)}.</div>;
    } else if (c.status === 'voting') {
      body = amTarget ? (
        <div className="ch-wait">Die anderen legen gerade fest, wie viele Punkte das wert ist · {ptsVotes.length}/{majority}</div>
      ) : (
        <>
          <div className="ch-ask">Wie viele Punkte ist das wert?</div>
          <div className="ch-chips">
            {CH_POINTS.map(p => (
              <button key={p} className={`ch-chip ${Number(myVote(c.id, 'points')?.points) === p ? 'on' : ''}`} onClick={() => onVote(c.id, 'points', p)}>{p}</button>
            ))}
          </div>
          <div className="ch-progress">{ptsVotes.length} von {majority} Stimmen · danach geht's los</div>
        </>
      );
    } else if (c.status === 'open') {
      body = amTarget ? (
        <>
          {needsPhoto && <PhotoButtons onFile={(f) => onPhoto(c.id, f)} label="Foto machen" />}
          <button className={`ch-btn good wide ${needsPhoto ? 'disabled' : ''}`} disabled={needsPhoto}
            onClick={() => onResolve(c.id, { status: 'judging' })}>
            <Check size={18} /> {needsPhoto ? 'Erst Foto, dann melden' : 'Geschafft melden'}
          </button>
          <button className="ch-link" onClick={async () => {
            if (await appConfirm('Aufgeben? Die Challenge zählt dann als nicht geschafft.', { title: 'Aufgeben?', okLabel: 'Aufgeben' })) onResolve(c.id, { status: 'failed' });
          }}>Aufgeben</button>
        </>
      ) : <div className="ch-wait">⏳ {nm(c.toUser)} ist dran.</div>;
    } else if (c.status === 'judging') {
      body = amTarget ? (
        <div className="ch-wait">Die Gruppe stimmt ab, ob es zählt · {yes} ja / {no} nein</div>
      ) : (
        <>
          <div className="ch-ask">Zählt das?</div>
          <div className="ch-actions two">
            <button className={`ch-btn good ${myVote(c.id, 'done')?.verdict === 'done' ? 'on' : ''}`} onClick={() => onVote(c.id, 'done', 'done')}><Check size={18} /> Zählt</button>
            <button className={`ch-btn bad ${myVote(c.id, 'done')?.verdict === 'failed' ? 'on' : ''}`} onClick={() => onVote(c.id, 'done', 'failed')}><X size={18} /> Zählt nicht</button>
          </div>
          <div className="ch-progress">{yes} ja · {no} nein · {majority} entscheiden</div>
        </>
      );
    }

    return (
      <div key={c.id} id={`chal-${c.id}`} className={`ch-card ${c.status} ${highlightId === c.id ? 'flash' : ''}`}>
        <div className="ch-head">
          <span className="ch-av">{emo(c.toUser)}</span>
          <span className="ch-who">
            <b>{nm(c.toUser)}</b>
            <small>von {nm(c.fromUser)} · {fmtRelTime(c.created)}</small>
          </span>
          <span className="ch-pts">{pts}<small>Pkt</small></span>
        </div>
        <div className="ch-text">{visible ? c.text : '🤫 Geheime Challenge'}</div>
        {(c.isPhoto || c.secret) && (
          <div className="ch-tags">
            {c.secret && <span>🤫 Geheim</span>}
            {c.isPhoto && <span>📸 Fotobeweis</span>}
          </div>
        )}
        {c.photo && visible && <ProofPhoto url={challengePhotoUrl(c)} thumb={challengePhotoUrl(c, '0x480')} />}
        {!c.secret && !isResolved(c) && steps(c)}
        {body}
        {canManage(c) && (
          <button className="ch-more" onClick={() => setManageId(manageId === c.id ? null : c.id)} aria-label="Optionen">
            <Ellipsis size={18} />
          </button>
        )}
        {manageId === c.id && manageRow(c)}
      </div>
    );
  };

  const renderGroup = (c) => {
    const es = entriesFor(c.id).sort((a, b) => isMyEntry(b) - isMyEntry(a)); // mine first
    const reward = Number(c.reward) || 0;
    const done = es.filter(en => en.status === 'done').length;
    return (
      <div key={c.id} id={`chal-${c.id}`} className={`ch-card group ${highlightId === c.id ? 'flash' : ''}`}>
        <div className="ch-head">
          <span className="ch-av">{c.couples ? '💞' : '👥'}</span>
          <span className="ch-who">
            <b>{c.couples ? `${es.length} Pärchen` : `${es.length} Leute`}</b>
            <small>von {nm(c.fromUser)} · {fmtRelTime(c.created)}</small>
          </span>
          <span className="ch-pts">{reward}<small>Pkt</small></span>
        </div>
        <div className="ch-text">{c.text}</div>
        {(c.isPhoto || c.allCouples) && (
          <div className="ch-tags">
            {c.isPhoto && <span>📸 Fotobeweis</span>}
            {c.allCouples && <span>💞 Auch für neue Pärchen</span>}
          </div>
        )}
        <div className="ch-entries">
          {es.map(en => {
            const st = en.status || 'pending';
            const mineE = isMyEntry(en);
            return (
              <div key={en.id} className={`ch-entry ${st}`}>
                <div className="ch-entry-row">
                  <span className="ch-entry-av">{emo(en.user)}{en.partner ? emo(en.partner) : ''}</span>
                  <span className="ch-entry-name">{en.partner ? (mineE ? `Du & ${nm(en.user === me.id ? en.partner : en.user)}` : `${nm(en.user)} & ${nm(en.partner)}`) : nm(en.user)}</span>
                  <span className={`ch-entry-st ${st}`}>{st === 'done' ? '✓' : st === 'failed' ? '✗' : st === 'claimed' ? '🙋 gemeldet' : '⏳'}</span>
                </div>
                {en.photo && <ProofPhoto url={challengeEntryPhotoUrl(en)} thumb={challengeEntryPhotoUrl(en, '0x320')} />}
                {mineE && st === 'pending' && (c.isPhoto && !en.photo ? (
                  <>
                    <PhotoButtons onFile={(f) => onEntryPhoto(en.id, f)} label="Foto machen" />
                    <div className="ch-progress">Mit dem Foto ist die Challenge gemeldet{en.partner ? ', eins für euch beide reicht' : ''}.</div>
                  </>
                ) : (
                  <button className="ch-btn good wide" onClick={() => onEntryResolve(en.id, { status: 'claimed' })}><Check size={16} /> Geschafft melden</button>
                ))}
                {mineE && st === 'claimed' && !canManage(c) && (
                  <button className="ch-link" onClick={() => onEntryResolve(en.id, { status: 'pending' })}>Meldung zurückziehen</button>
                )}
                {canManage(c) && (st === 'pending' || st === 'claimed') && (
                  <div className="ch-actions two small">
                    <button className="ch-btn good" onClick={() => onEntryResolve(en.id, { status: 'done' })}>✓ +{reward}</button>
                    <button className="ch-btn bad" onClick={() => onEntryResolve(en.id, { status: 'failed' })}>✗</button>
                  </div>
                )}
                {canManage(c) && (st === 'done' || st === 'failed') && (
                  <button className="ch-link" onClick={() => onEntryResolve(en.id, { status: 'pending' })}>Zurücksetzen</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="ch-progress">{done} von {es.length} geschafft{canManage(c) ? ` · du entscheidest ${c.couples ? 'pro Pärchen' : 'pro Person'}` : ''}</div>
        {canManage(c) && (
          <button className="ch-more" onClick={() => setManageId(manageId === c.id ? null : c.id)} aria-label="Optionen"><Ellipsis size={18} /></button>
        )}
        {manageId === c.id && manageRow(c)}
      </div>
    );
  };
  const card = (c) => (c.group ? renderGroup(c) : renderSingle(c));
  const section = (title, list) => list.length > 0 && (
    <section className="ab-section">
      <div className="ab-section-title">{title}</div>
      <div className="ch-list">{list.map(card)}</div>
    </section>
  );

  return (
    <div className="ch">
      <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setComposeOpen(true)} disabled={others.length === 0}>
        <Plus size={20} /><span>Challenge stellen</span>
      </button>

      <div className="ch-seg" role="tablist">
        <button role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Aktiv{active.length ? ` · ${active.length}` : ''}</button>
        <button role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Erledigt{resolved.length ? ` · ${resolved.length}` : ''}</button>
      </div>

      {tab === 'active' && (active.length === 0 ? (
        <div className="ab-empty">
          <div className="ab-empty-emoji">🎯</div>
          <h3>Gerade keine offenen Challenges</h3>
          <p>Fordere jemanden heraus. Die Gruppe legt die Punkte fest und entscheidet am Ende, ob es zählt.</p>
        </div>
      ) : (
        <>
          {section('Du bist dran', mine)}
          {section('Wartet auf dich', toDo)}
          {section('Läuft gerade', rest)}
        </>
      ))}
      {tab === 'done' && (resolved.length === 0
        ? <div className="ab-empty"><div className="ab-empty-emoji">🏁</div><h3>Noch nichts entschieden</h3><p>Abgeschlossene Challenges landen hier.</p></div>
        : <div className="ch-list">{resolved.map(card)}</div>)}

      {composeOpen && (
        <ChallengeComposer me={me} others={others} members={members} admin={admin} onSetCouple={onSetCouple}
          onClose={() => setComposeOpen(false)}
          onSubmit={async (data) => { await onCreate(data); setComposeOpen(false); setTab('active'); }} />
      )}
    </div>
  );
}

const COUPLE_IDEAS = [
  { text: 'Schickt ein Foto von euch auf dem Hinweg', reward: 3, photo: true },
  { text: 'Stellt euer allererstes gemeinsames Foto nach', reward: 5, photo: true },
  { text: 'Zeigt uns eure beste Hebefigur aus Dirty Dancing', reward: 5, photo: true },
  { text: 'Tauscht ein Kleidungsstück und behaltet es eine Stunde an', reward: 4, photo: true },
  { text: 'Legt zusammen einen Discofox aufs Parkett', reward: 4 },
];

// Three short steps instead of one long form: Wen → Was → Feinschliff.
function ChallengeComposer({ me, others, members, admin, onSetCouple, onSubmit, onClose }) {
  const [step, setStep] = useState(0);
  const couples = useContext(CouplesContext);
  const [forCouples, setForCouples] = useState(false);
  const [pairIds, setPairIds] = useState([]); // picked couples by key
  const [editCouples, setEditCouples] = useState(false);
  const [laterPairs, setLaterPairs] = useState(true); // couples entered later get it too
  const pairKey = (c) => c.join('|');
  const pairs = couples.filter(c => pairIds.includes(pairKey(c)));
  const nameOf = (id) => (id === me.id ? 'Du' : members.find(m => m.expand?.user?.id === id)?.expand.user.displayName || '?');
  const emojiOf = (id) => members.find(m => m.expand?.user?.id === id)?.expand.user.emoji || '🍺';
  const pairName = (c) => (c[1] === me.id ? [c[1], c[0]] : c).map(nameOf).join(' & ');
  const [targets, setTargets] = useState([]);
  const [random, setRandom] = useState(false);
  const [includeMe, setIncludeMe] = useState(false);
  const [text, setText] = useState('');
  const [reward, setReward] = useState(3);
  const [photoChoice, setPhotoChoice] = useState(null); // null = guess from the text
  const isPhoto = photoChoice ?? /\b(foto|selfie|bild|schnappschuss)/i.test(text);
  const [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const freshIdeas = () => {
    const out = [];
    for (let i = 0; i < 12 && out.length < 3; i++) {
      const c = randomChallenge(out.map(x => x.text).join('|'));
      if (c && !out.some(x => x.text === c.text)) out.push(c);
    }
    return out;
  };
  const [ideas, setIdeas] = useState(freshIdeas);

  const allPairs = forCouples && pairs.length === couples.length;
  const group = forCouples || (!random && targets.length > 1);
  const single = !forCouples && (random || targets.length === 1);
  const toggle = (id) => { setRandom(false); setTargets(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]); };
  const who = forCouples ? (allPairs && (pairs.length > 1 || laterPairs) ? 'Alle Pärchen' : pairs.map(pairName).join(', ')) : random ? 'Zufall' : targets.length === others.length && others.length > 1 ? 'Alle' :
    targets.map(id => others.find(u => u.id === id)?.displayName || '?').join(', ');
  const canNext = step === 0 ? (forCouples ? pairs.length > 0 && !editCouples : random || targets.length > 0) : step === 1 ? text.trim().length >= 2 : true;
  useEffect(() => { if (!single) setSecret(false); }, [single]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (forCouples) {
        await onSubmit({ couples: pairs, allCouples: allPairs && laterPairs, text: text.trim(), reward, isPhoto });
      } else if (group) {
        await onSubmit({ group: true, participants: [...targets, ...(includeMe ? [me.id] : [])], text: text.trim(), reward, isPhoto });
      } else {
        const toUsers = random ? [others[Math.floor(Math.random() * others.length)].id] : targets;
        await onSubmit({ toUsers, text: text.trim(), reward, secret, isPhoto });
      }
    } finally { setBusy(false); }
  };

  const titles = ['Wen forderst du heraus?', 'Was soll passieren?', 'Feinschliff'];
  return (
    <ModuleSettingsDrawer title={`${titles[step]}`} onClose={onClose}>
      <div className="chc">
        <div className="chc-dots" aria-label={`Schritt ${step + 1} von 3`}>
          {[0, 1, 2].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}
        </div>

        {step === 0 && (members.length > 2 || couples.length > 0) && (
          <div className="ch-seg" role="tablist" style={{ margin: 0 }}>
            <button role="tab" aria-selected={!forCouples} className={!forCouples ? 'on' : ''} onClick={() => setForCouples(false)}>Einzelne</button>
            <button role="tab" aria-selected={forCouples} className={forCouples ? 'on' : ''} onClick={() => {
              setForCouples(true);
              if (!pairIds.length) setPairIds(couples.map(pairKey));
            }}>💞 Pärchen</button>
          </div>
        )}

        {step === 0 && forCouples && (couples.length === 0 || editCouples ? (
          <>
            <CouplesEditor members={members} me={me} admin={admin} onSet={onSetCouple} />
            {couples.length > 0 && (
              <button className="ch-btn secondary" onClick={() => { setEditCouples(false); setPairIds(couples.map(pairKey)); }}>Fertig</button>
            )}
          </>
        ) : (
          <>
            <div className="cpl-pick">
              {couples.map(c => {
                const k = pairKey(c); const on = pairIds.includes(k);
                return (
                  <button key={k} className={`cp-pick-btn ${on ? 'on' : ''}`} aria-pressed={on}
                    onClick={() => setPairIds(prev => (on ? prev.filter(x => x !== k) : [...prev, k]))}>
                    {on && <span className="cp-pick-badge">✓</span>}
                    <span className="cp-pick-emoji">{emojiOf(c[0])}{emojiOf(c[1])}</span>
                    <span className="cp-pick-name">{pairName(c)}</span>
                  </button>
                );
              })}
            </div>
            <p className="chc-hint">Jedes Pärchen hat eine gemeinsame Aufgabe: Ein Foto oder eine Meldung reicht, die Punkte bekommen beide.</p>
            <button className="ch-link" onClick={() => setEditCouples(true)}>Pärchen ändern</button>
          </>
        ))}

        {step === 0 && !forCouples && (
          <>
            <div className="chc-quick">
              <button className={`ch-chip wide ${random ? 'on' : ''}`} onClick={() => { setRandom(r => !r); setTargets([]); }}>🎲 Zufall</button>
              {others.length > 1 && (
                <button className={`ch-chip wide ${!random && targets.length === others.length ? 'on' : ''}`}
                  onClick={() => { setRandom(false); setTargets(targets.length === others.length ? [] : others.map(u => u.id)); }}>👥 Alle</button>
              )}
            </div>
            <div className="cp-pick">
              {others.map(u => (
                <button key={u.id} className={`cp-pick-btn ${targets.includes(u.id) ? 'on' : ''}`} onClick={() => toggle(u.id)}>
                  {targets.includes(u.id) && <span className="cp-pick-badge">✓</span>}
                  <span className="cp-pick-emoji">{u.emoji || '🍺'}</span>
                  <span className="cp-pick-name">{u.displayName}</span>
                </button>
              ))}
            </div>
            <p className="chc-hint">
              {random ? 'Wen es trifft, entscheidet das Los beim Abschicken.' :
                group ? 'Alle Ausgewählten bekommen dieselbe Aufgabe und melden sie einzeln.' :
                  'Du kannst auch mehrere antippen.'}
            </p>
            {group && (
              <button className="ab-row chc-row" onClick={() => setIncludeMe(v => !v)} role="switch" aria-checked={includeMe}>
                <span className="ab-row-main"><span className="ab-row-title">Ich mache selbst mit</span></span>
                <span className={`ab-switch-ctl ${includeMe ? 'on' : ''}`}><span /></span>
              </button>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <textarea className="ww-textarea chc-text" rows={3} maxLength={280} value={text} autoFocus
              onChange={e => setText(e.target.value)} placeholder={forCouples ? 'z. B. Schickt ein Foto von euch auf dem Hinweg' : 'z. B. Bestell die nächste Runde auf Französisch'} />
            <div className="chc-ideas-head">
              <span>Ideen</span>
              {!forCouples && <button className="ch-link" onClick={() => setIdeas(freshIdeas())}><Dice5 size={15} /> Neue Ideen</button>}
            </div>
            <div className="chc-ideas">
              {(forCouples ? COUPLE_IDEAS : ideas).map(c => (
                <button key={c.text} className="chc-idea" onClick={() => { setText(c.text); setReward(c.reward || 3); setPhotoChoice(!!c.photo); }}>
                  {c.text}{c.photo ? ' 📸' : ''}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="chc-summary">
              <div><span>An</span><b>{who}</b></div>
              <div><span>Aufgabe</span><b>{text}</b></div>
            </div>
            <div className="chc-points">
              <div>
                <div className="chc-points-label">Punkte</div>
                <div className="chc-points-sub">
                  {forCouples ? 'für beide, wenn sie es schaffen' : group ? 'pro Person, die es schafft' : secret ? 'zahlst du aus deinen Punkten' : 'Vorschlag, die Gruppe stimmt ab'}
                </div>
              </div>
              <div className="chc-stepper">
                <button onClick={() => setReward(r => Math.max(1, r - 1))} aria-label="Weniger">−</button>
                <b>{reward}</b>
                <button onClick={() => setReward(r => Math.min(50, r + 1))} aria-label="Mehr">+</button>
              </div>
            </div>
            <div className="ab-group" style={{ marginTop: 12 }}>
              <button className="ab-row" onClick={() => setPhotoChoice(!isPhoto)} role="switch" aria-checked={isPhoto}>
                <span className="ab-row-icon">📸</span>
                <span className="ab-row-main"><span className="ab-row-title">Fotobeweis nötig</span></span>
                <span className={`ab-switch-ctl ${isPhoto ? 'on' : ''}`}><span /></span>
              </button>
              {allPairs && (
                <button className="ab-row" onClick={() => setLaterPairs(v => !v)} role="switch" aria-checked={laterPairs}>
                  <span className="ab-row-icon">💞</span>
                  <span className="ab-row-main">
                    <span className="ab-row-title">Auch für neue Pärchen</span>
                    <span className="ab-row-sub">Wer später dazukommt, bekommt sie automatisch</span>
                  </span>
                  <span className={`ab-switch-ctl ${laterPairs ? 'on' : ''}`}><span /></span>
                </button>
              )}
              {single && (
                <button className="ab-row" onClick={() => setSecret(v => !v)} role="switch" aria-checked={secret}>
                  <span className="ab-row-icon">🤫</span>
                  <span className="ab-row-main">
                    <span className="ab-row-title">Geheim</span>
                    <span className="ab-row-sub">Nur ihr beide seht den Text, du entscheidest allein</span>
                  </span>
                  <span className={`ab-switch-ctl ${secret ? 'on' : ''}`}><span /></span>
                </button>
              )}
            </div>
          </>
        )}

        <div className="chc-nav">
          {step > 0 && <button className="ch-btn secondary" onClick={() => setStep(s => s - 1)}>Zurück</button>}
          {step < 2
            ? <button className={`ch-btn primary ${canNext ? '' : 'disabled'}`} disabled={!canNext} onClick={() => setStep(s => s + 1)}>Weiter</button>
            : <button className="ch-btn primary" disabled={busy} onClick={submit}>{busy ? <span className="ww-spinner" /> : <Target size={18} />} Challenge stellen</button>}
        </div>
      </div>
    </ModuleSettingsDrawer>
  );
}
