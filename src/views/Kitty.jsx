import { useState, useMemo } from 'react';
import { Plus, Check, X, RotateCcw, Trash2, Pencil } from 'lucide-react';
import { expenseShares, kittySettlement } from '../lib/points.js';
import { appConfirm, ModuleSettingsDrawer } from '../ui.jsx';

export function KittyView({ me, kitty, members, admin, onPatch }) {
  const users = members.map(m => m.expand?.user).filter(Boolean);
  const expenses = kitty?.expenses || [];
  const externals = Array.isArray(kitty?.externals) ? kitty.externals : [];
  const done = Array.isArray(kitty?.done) ? kitty.done : [];

  // Unified "party" list: app members + external (non-app) people.
  const parties = [
    ...users.map(u => ({ id: u.id, name: u.displayName || u.email?.split('@')[0] || '?', emoji: u.emoji || '🍺', external: false })),
    ...externals.map(x => ({ id: x.id, name: x.name, emoji: '👤', external: true })),
  ];
  const partyById = (id) => parties.find(p => p.id === id);

  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState(null); // set → the drawer edits instead of creating
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(me.id);
  const [participants, setParticipants] = useState(() => parties.map(p => p.id));
  const [extName, setExtName] = useState('');
  // Per-person overrides: { [id]: { type: 'fixed'|'percent', value: '…' } }.
  // Anyone not in here splits the remainder equally.
  const [shares, setShares] = useState({});

  const openAdd = () => {
    setEditId(null);
    setDesc(''); setAmount(''); setPaidBy(me.id);
    setParticipants(parties.map(p => p.id));
    setExtName(''); setShares({});
    setShowAdd(true);
  };

  // Editing reuses the whole add form — same fields, same validation, same
  // live preview. Stored share values are numbers; the inputs want strings.
  const openEdit = (exp) => {
    setEditId(exp.id);
    setDesc(exp.desc || '');
    setAmount(String(exp.amount ?? '').replace('.', ','));
    setPaidBy(exp.paidBy);
    setParticipants([...(exp.participants || [])]);
    const s = {};
    for (const [id, v] of Object.entries(exp.shares || {})) {
      s[id] = { type: v.type, value: String(v.value).replace('.', ',') };
    }
    setShares(s);
    setExtName('');
    setShowAdd(true);
  };

  const toggleParticipant = (uid) => {
    setParticipants(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
    // Dropping someone drops their override too, so it can't linger invisibly.
    setShares(prev => { const n = { ...prev }; delete n[uid]; return n; });
  };
  const cycleShareType = (uid) => setShares(prev => {
    const cur = prev[uid]?.type;
    const next = cur === undefined ? 'fixed' : cur === 'fixed' ? 'percent' : undefined;
    const n = { ...prev };
    if (next === undefined) delete n[uid];
    else n[uid] = { type: next, value: prev[uid]?.value ?? '' };
    return n;
  });
  const setShareValue = (uid, value) => setShares(prev =>
    prev[uid] ? { ...prev, [uid]: { ...prev[uid], value } } : prev);

  // Live preview of who owes what, using the same math as the settlement.
  const parsedAmount = parseFloat(String(amount).replace(',', '.'));
  const cleanShares = useMemo(() => {
    const out = {};
    for (const [id, s] of Object.entries(shares)) {
      const v = parseFloat(String(s.value).replace(',', '.'));
      if (participants.includes(id) && v > 0) out[id] = { type: s.type, value: v };
    }
    return out;
  }, [shares, participants]);
  const preview = useMemo(() => {
    if (!(parsedAmount > 0) || participants.length === 0) return null;
    return expenseShares(
      { amount: parsedAmount, participants, shares: cleanShares },
      parties.map(p => p.id)
    );
  }, [parsedAmount, participants, cleanShares, parties.length]);
  const allocated = Object.entries(cleanShares).reduce(
    (s, [, v]) => s + (v.type === 'fixed' ? v.value : (parsedAmount || 0) * v.value / 100), 0);
  const overAllocated = parsedAmount > 0 && allocated > parsedAmount + 0.005;

  // Any change to the expense set means confirmations are stale — clear `done`.
  const saveExpense = () => {
    const amt = parseFloat(amount.replace(',', '.'));
    if (!desc.trim() || isNaN(amt) || amt <= 0 || participants.length === 0) return;
    const hasShares = Object.keys(cleanShares).length > 0;
    const fields = {
      desc: desc.trim(),
      amount: Math.round(amt * 100) / 100,
      paidBy,
      participants: [...participants],
      // Only carry the key when overrides exist, so an expense edited back to
      // an even split looks exactly like a plain one again.
      ...(hasShares ? { shares: cleanShares } : {}),
    };
    const next = editId
      ? expenses.map(e => {
          if (e.id !== editId) return e;
          const { shares: _dropped, ...rest } = e; // stale overrides must not survive
          return { ...rest, ...fields, editedBy: me.id, editedAt: new Date().toISOString() };
        })
      : [...expenses, { id: String(Date.now()), ...fields, createdBy: me.id, createdAt: new Date().toISOString() }];

    onPatch({ expenses: next, done: [] });
    setShowAdd(false); setEditId(null);
  };

  const deleteExpense = async (id) => {
    if (!await appConfirm('Ausgabe löschen?', { title: 'Ausgabe löschen?' })) return;
    onPatch({ expenses: expenses.filter(e => e.id !== id), done: [] });
  };

  const addExternal = () => {
    const name = extName.trim();
    if (name.length < 1) return;
    const id = `ext-${Date.now()}`;
    onPatch({ externals: [...externals, { id, name }] });
    setParticipants(prev => [...prev, id]); // auto-include the new person
    setExtName('');
  };
  const removeExternal = (id) => {
    onPatch({ externals: externals.filter(x => x.id !== id) });
    setParticipants(prev => prev.filter(p => p !== id));
    if (paidBy === id) setPaidBy(me.id);
  };

  const toggleDone = () => {
    const next = done.includes(me.id) ? done.filter(d => d !== me.id) : [...done, me.id];
    onPatch({ done: next });
  };

  const totalAmount = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const settlement = kittySettlement(expenses, parties);
  const iAmDone = done.includes(me.id);
  const doneCount = users.filter(u => done.includes(u.id)).length;
  const allDone = users.length > 0 && doneCount === users.length;

  const fmt = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="ww-mod-panel">
      <div className="ww-kitty-header">
        <div className="ww-kitty-total">
          <span className="ww-kitty-total-label">Gesamt</span>
          <span className="ww-kitty-total-val">{fmt(totalAmount)} €</span>
        </div>
        <button className="ww-icon-btn" onClick={openAdd} aria-label="Ausgabe hinzufügen">
          <Plus size={18} />
        </button>
      </div>

      {expenses.length === 0 && (
        <div className="ww-kitty-empty">
          <div style={{ fontSize: 32 }}>💰</div>
          <div>Noch keine Ausgaben. Wer etwas ausgelegt hat, trägt es mit + ein.</div>
        </div>
      )}

      <div className="ww-kitty-list">
        {[...expenses].reverse().map(exp => {
          const payer = partyById(exp.paidBy);
          const canDelete = admin || exp.createdBy === me.id || exp.paidBy === me.id;
          const parts = (exp.participants || []).map(pid => partyById(pid)).filter(Boolean);
          // Must go through expenseShares — a custom split makes the naive
          // amount/participants division wrong.
          const owedByParty = expenseShares(exp, parties.map(p => p.id));
          const myShare = owedByParty[me.id] || 0;
          const customSplit = !!(exp.shares && Object.keys(exp.shares).length);
          return (
            // The buttons get their own column instead of floating over the
            // card — absolutely positioned they collided with the amount.
            <div key={exp.id} className="ww-kitty-expense">
              <div className="ww-kitty-exp-main">
                <div className="ww-kitty-exp-top">
                  <span className="ww-kitty-exp-desc">{exp.desc}</span>
                  <span className="ww-kitty-exp-amount">{fmt(exp.amount)} €</span>
                </div>
                <div className="ww-kitty-exp-meta">
                  <span>{payer?.emoji || '🍺'} {payer?.name || '?'} hat bezahlt</span>
                  <span className="ww-kitty-exp-parts">
                    {parts.map(u => u.emoji || '🍺').join('')} {customSplit ? '⚖️ individuell' : `÷${parts.length}`}
                    {myShare > 0.005 && <span className="ww-kitty-myshare"> · mein Anteil: {fmt(myShare)} €</span>}
                  </span>
                </div>
              </div>
              {canDelete && (
                <div className="ww-kitty-exp-actions">
                  <button onClick={() => openEdit(exp)} aria-label="Bearbeiten" title="Bearbeiten">
                    <Pencil size={15} />
                  </button>
                  <button onClick={() => deleteExpense(exp.id)} aria-label="Löschen" title="Löschen">
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {expenses.length > 0 && (
        <div className="ww-kitty-settlement">
          <div className="ww-section-head"><h3>Abrechnung</h3></div>
          {settlement.length === 0 ? (
            <div className="ww-muted" style={{ textAlign: 'center', padding: '12px 0' }}>Alles ausgeglichen ✓</div>
          ) : (
            settlement.map((tx, i) => {
              const from = partyById(tx.from);
              const to = partyById(tx.to);
              return (
                <div key={i} className="ww-kitty-tx">
                  <span className="ww-kitty-tx-from">{from?.emoji || '🍺'} {from?.name || '?'}</span>
                  <span className="ww-kitty-tx-arrow">→</span>
                  <span className="ww-kitty-tx-to">{to?.emoji || '🍺'} {to?.name || '?'}</span>
                  <span className="ww-kitty-tx-amt">{fmt(tx.amount)} €</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Final-status: everyone confirms when they've submitted all expenses */}
      <div className="ww-kitty-done">
        <div className="ww-section-head"><h3>Wer ist fertig?</h3></div>
        {allDone ? (
          <div className="ww-kitty-alldone">Alle sind fertig, ihr könnt ausgleichen 💸</div>
        ) : (
          <div className="ww-muted" style={{ fontSize: 12, marginBottom: 8 }}>
            {doneCount} von {users.length} haben alles eingereicht. Erst ausgleichen, wenn alle fertig sind.
          </div>
        )}
        <div className="ww-kitty-done-chips">
          {users.map(u => (
            <span key={u.id} className={`ww-kitty-done-chip ${done.includes(u.id) ? 'on' : ''}`}>
              {done.includes(u.id) ? '✓' : '…'} {u.emoji || '🍺'} {u.displayName || u.email?.split('@')[0]}
            </span>
          ))}
        </div>
        <button className={`ww-big-cta ${iAmDone ? '' : 'green'}`} style={{ marginTop: 10 }} onClick={toggleDone}>
          {iAmDone ? <><RotateCcw size={18} /><span>Doch noch nicht fertig</span></> : <><Check size={20} /><span>Fertig, alles eingereicht</span></>}
        </button>
      </div>

      {showAdd && (
        <ModuleSettingsDrawer
          title={editId ? '✏️ Ausgabe bearbeiten' : '💰 Ausgabe eintragen'}
          onClose={() => { setShowAdd(false); setEditId(null); }}
        >
          <label className="ww-label">Wofür?</label>
          <input
            className="ww-input"
            placeholder="z.B. Pizza, Getränke, Eintritt…"
            value={desc}
            onChange={e => setDesc(e.target.value)}
          />
          <label className="ww-label">Betrag in €</label>
          <input
            className="ww-input"
            type="text"
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={e => setAmount(e.target.value)}
          />
          <label className="ww-label">Wer hat bezahlt?</label>
          <div className="ww-kitty-pickers">
            {parties.map(p => (
              <button
                key={p.id}
                className={`ww-kitty-picker ${paidBy === p.id ? 'sel' : ''}`}
                onClick={() => setPaidBy(p.id)}
              >
                <span>{p.emoji}</span>
                <span className="ww-kitty-picker-name">{p.name}</span>
              </button>
            ))}
          </div>
          <label className="ww-label">Für wen?</label>
          <div className="ww-kitty-pickers">
            {parties.map(p => (
              <button
                key={p.id}
                className={`ww-kitty-picker ${participants.includes(p.id) ? 'sel' : ''}`}
                onClick={() => toggleParticipant(p.id)}
              >
                <span>{p.emoji}</span>
                <span className="ww-kitty-picker-name">{p.name}</span>
              </button>
            ))}
          </div>

          <label className="ww-label">Wie aufteilen?</label>
          <p className="ww-muted" style={{ fontSize: 11, marginTop: -4 }}>
            Standard: alle teilen gleich. Tippe auf <b>=</b>, um jemandem einen festen
            Betrag (<b>€</b>) oder Prozentsatz (<b>%</b>) zu geben, der Rest wird
            gleichmäßig auf die anderen verteilt.
          </p>
          <div className="ww-kitty-splits">
            {parties.filter(p => participants.includes(p.id)).map(p => {
              const s = shares[p.id];
              const owed = preview?.[p.id];
              return (
                <div key={p.id} className="ww-kitty-split-row">
                  <span className="ww-kitty-split-name">{p.emoji} {p.name}</span>
                  <button type="button" className={`ww-kitty-split-mode ${s ? 'on' : ''}`}
                    onClick={() => cycleShareType(p.id)}
                    title="Gleich / fester Betrag / Prozent">
                    {s?.type === 'fixed' ? '€' : s?.type === 'percent' ? '%' : '='}
                  </button>
                  {s ? (
                    <input className="ww-input ww-kitty-split-val" type="text" inputMode="decimal"
                      placeholder={s.type === 'fixed' ? '20' : '50'}
                      value={s.value} onChange={e => setShareValue(p.id, e.target.value)} />
                  ) : (
                    <span className="ww-kitty-split-hint">gleich</span>
                  )}
                  <span className="ww-kitty-split-owed">
                    {owed !== undefined ? `${(Math.round(owed * 100) / 100).toFixed(2)} €` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
          {overAllocated && (
            <div className="ww-err" style={{ marginTop: 8 }}>
              ⚠️ Die festen Anteile ergeben {allocated.toFixed(2)} €, das ist mehr als die
              Ausgabe ({parsedAmount.toFixed(2)} €). Die anderen zahlen dann nichts.
            </div>
          )}

          <label className="ww-label">Jemand ohne App dazunehmen</label>
          {externals.length > 0 && (
            <div className="ww-kitty-ext-list">
              {externals.map(x => (
                <span key={x.id} className="ww-kitty-ext-chip">
                  👤 {x.name}
                  <button onClick={() => removeExternal(x.id)} aria-label="Entfernen"><X size={11} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="ww-kitty-ext-add">
            <input
              className="ww-input" placeholder="Name z.B. Tom (extern)"
              value={extName} maxLength={30}
              onChange={e => setExtName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addExternal()}
            />
            <button className="ww-mini-btn" onClick={addExternal} disabled={!extName.trim()}><Plus size={13} /> Add</button>
          </div>

          {/* The per-person amounts live in the AUFTEILUNG table above — a
              flat "÷ headcount" line here would contradict custom splits. */}
          <button
            className={`ww-big-cta ${desc.trim() && amount && participants.length > 0 ? '' : 'disabled'}`}
            onClick={saveExpense}
            disabled={!desc.trim() || !amount || participants.length === 0}
          >
            {editId ? <><Check size={20} /><span>Änderungen speichern</span></> : <><Plus size={20} /><span>Eintragen</span></>}
          </button>
        </ModuleSettingsDrawer>
      )}
    </div>
  );
}
