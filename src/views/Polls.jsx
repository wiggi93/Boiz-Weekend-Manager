import { useState, useEffect, useMemo } from 'react';
import { Plus, Check, X, Eye, EyeOff, Trash2 } from 'lucide-react';

// ============================================================
// Bottom nav / toast / helpers
// ============================================================

// ============================================================
// Tools view — its own bottom-nav page, separate from game modules.
// Lists every available tool; tapping opens it inline with a back link.
// ============================================================
// ============================================================
// Polls / Umfragen tool
// ============================================================
export function PollsView({ me, admin, members, polls, pollVotes, onCreate, onUpdate, onDelete, onVote }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="ww-polls">
      <p className="ww-muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Umfragen fürs Event — funktionieren auch bevor das Event gestartet ist.
      </p>

      {admin && !creating && (
        <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setCreating(true)}>
          <Plus size={18} /><span>Neue Umfrage</span>
        </button>
      )}
      {admin && creating && (
        <PollComposer
          onCancel={() => setCreating(false)}
          onSubmit={(data) => { onCreate(data); setCreating(false); }}
        />
      )}

      {polls.length === 0 && !creating && (
        <div className="ww-empty" style={{ marginTop: 14 }}>Noch keine Umfragen.</div>
      )}

      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {polls.map(p => (
          <PollCard
            key={p.id} poll={p} me={me} admin={admin} members={members}
            votes={pollVotes.filter(v => v.poll === p.id)}
            onVote={onVote} onUpdate={onUpdate} onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  );
}

function PollComposer({ onCancel, onSubmit }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowText, setAllowText] = useState(false);
  const validOpts = options.map(o => o.trim()).filter(Boolean);
  const valid = question.trim().length >= 3 && (validOpts.length >= 2 || allowText);

  const submit = () => {
    if (!valid) return;
    const opts = validOpts.map((label, i) => ({ id: `o${i}_${Math.random().toString(36).slice(2, 6)}`, label }));
    onSubmit({ question: question.trim(), options: opts, allowText });
  };

  return (
    <div className="ww-poll-composer">
      <label className="ww-label">FRAGE</label>
      <input className="ww-input" value={question} onChange={e => setQuestion(e.target.value)}
        placeholder="z.B. Was wollen wir essen?" maxLength={200} />
      <label className="ww-label">ANTWORT-OPTIONEN</label>
      {options.map((o, i) => (
        <div key={i} className="ww-poll-opt-row">
          <input className="ww-input" style={{ margin: 0 }} value={o} maxLength={60}
            placeholder={`Option ${i + 1} (z.B. ${i === 0 ? 'Pizza' : 'Grillen'})`}
            onChange={e => setOptions(arr => arr.map((x, j) => j === i ? e.target.value : x))} />
          {options.length > 2 && (
            <button className="ww-mini-btn red" onClick={() => setOptions(arr => arr.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      <button className="ww-mini-btn" onClick={() => setOptions(arr => [...arr, ''])} style={{ marginTop: 6 }}>
        <Plus size={12} /> Option
      </button>
      <button
        className={`ww-module-toggle ${allowText ? 'on' : ''}`}
        onClick={() => setAllowText(v => !v)}
        style={{ width: '100%', marginTop: 12 }}
      >
        <span className="ww-mod-icon">✏️</span>
        <span className="ww-mod-name">Freitext-Antwort erlauben</span>
        {allowText ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
      <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid} onClick={submit}>
        <Check size={18} /><span>Umfrage starten</span>
      </button>
      <button className="ww-text-btn" onClick={onCancel}><X size={14} /> abbrechen</button>
    </div>
  );
}

export function PollCard({ poll, me, admin, members, votes, onVote, onUpdate, onDelete }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const myVote = votes.find(v => v.user === me.id);
  const [text, setText] = useState(myVote?.text || '');
  useEffect(() => { setText(myVote?.text || ''); }, [myVote?.text]);

  const options = poll.options || [];
  const total = votes.filter(v => v.optionId).length;
  const countFor = (oid) => votes.filter(v => v.optionId === oid).length;
  const textAnswers = votes.filter(v => (v.text || '').trim()).map(v => ({
    user: usersById[v.user], text: v.text,
  }));

  const pick = (oid) => {
    if (poll.closed) return;
    onVote(poll.id, { optionId: oid, text: myVote?.text || '' });
  };
  const saveText = () => {
    if (poll.closed) return;
    onVote(poll.id, { optionId: myVote?.optionId || '', text: text.trim() });
  };

  return (
    <div className={`ww-poll-card ${poll.closed ? 'closed' : ''}`}>
      <div className="ww-poll-q-row">
        <div className="ww-poll-q">{poll.question}</div>
        {admin && (
          <div className="ww-poll-admin">
            <button className="ww-mini-btn" onClick={() => onUpdate(poll.id, { closed: !poll.closed })}>
              {poll.closed ? 'Öffnen' : 'Schließen'}
            </button>
            <button className="ww-mini-btn red" onClick={() => onDelete(poll.id)}><Trash2 size={12} /></button>
          </div>
        )}
      </div>
      {poll.closed && <div className="ww-poll-closed-tag">GESCHLOSSEN</div>}

      <div className="ww-poll-opts">
        {options.map(o => {
          const c = countFor(o.id);
          const pct = total > 0 ? Math.round((c / total) * 100) : 0;
          const mine = myVote?.optionId === o.id;
          return (
            <button key={o.id} className={`ww-poll-opt ${mine ? 'mine' : ''}`} onClick={() => pick(o.id)} disabled={poll.closed}>
              <div className="ww-poll-opt-bar" style={{ width: `${pct}%` }} />
              <span className="ww-poll-opt-label">{mine ? '✓ ' : ''}{o.label}</span>
              <span className="ww-poll-opt-count">{c} · {pct}%</span>
            </button>
          );
        })}
      </div>

      {poll.allowText && (
        <div className="ww-poll-text">
          <label className="ww-label">DEINE ANTWORT (FREITEXT)</label>
          <div className="ww-poll-opt-row">
            <textarea className="ww-textarea" style={{ margin: 0 }} rows={2} value={text}
              onChange={e => setText(e.target.value)} disabled={poll.closed}
              placeholder="Schreib was du willst…" />
          </div>
          <button className={`ww-mini-btn ${text.trim() !== (myVote?.text || '') ? '' : 'disabled'}`}
            onClick={saveText} disabled={poll.closed || text.trim() === (myVote?.text || '')} style={{ marginTop: 6 }}>
            <Check size={12} /> Antwort speichern
          </button>
          {textAnswers.length > 0 && (
            <div className="ww-poll-answers">
              {textAnswers.map((a, i) => (
                <div key={i} className="ww-poll-answer">
                  <b>{a.user?.emoji || '🍺'} {a.user?.displayName || a.user?.email || '?'}:</b> {a.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
