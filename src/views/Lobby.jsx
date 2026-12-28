import { useState } from 'react';
import { CalendarDays, Check, ChevronLeft, Crown, KeyRound, MessageCircle, Pause, Play, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { isSiteAdmin, isHost } from '../api.js';
import { formatEventDates, greeting, localISODay, statusLabel } from '../lib/format.js';
import { CreateEventForm, JoinForm, NavStack, TabBar, TopActions } from '../shell.jsx';
import { MirrorBall, ModuleSettingsDrawer, PageHeader } from '../ui.jsx';
import { ChatView } from './Chat.jsx';
import { FriendsView } from './Friends.jsx';
import { ProfileView } from './Profile.jsx';
import { PushHint } from './PushHint.jsx';

// ============================================================
// Home, outside of any event: events, chat, friends (profile: top bar)
// ============================================================

export function Lobby({
  me, memberships, allEvents, allUsers, view, setView, onPick, onJoin, onCreate,
  onLogout, onSaveProfile, onSavePrefs, onDeleteEvent, onToggleActiveAdmin, onSetUserRole, onDeleteUser, onSetUserApproved, onSetUserVerified,
  invites = [], onAcceptInvite, onDeclineInvite,
  people, usersById, dms, unreadBy, thread, setThread, onSend, onRetry, onReact, onDeleteMessage, onFriend,
  notifUnread, onOpenNotifs, scrollMemo,
}) {
  const siteAdmin = isSiteAdmin(me);
  const [sheet, setSheet] = useState(null); // 'join' | 'create'
  const [profileOpen, setProfileOpen] = useState(false); // on top of the current tab
  const tab = view === 'users' || view === 'admin' ? 'admin' : view;
  const unread = Object.values(unreadBy).reduce((a, b) => a + b, 0);
  const tabs = [
    { k: 'list', label: 'Events', icon: <CalendarDays size={23} />, badge: tab === 'list' ? 0 : invites.length },
    { k: 'chat', label: 'Chat', icon: <MessageCircle size={23} />, badge: tab === 'chat' && !thread ? 0 : unread },
    { k: 'friends', label: 'Freunde', icon: <Users size={23} />, badge: tab === 'friends' ? 0 : people.incoming.length },
    ...(siteAdmin ? [{ k: 'admin', label: 'Verwaltung', icon: <ShieldCheck size={23} /> }] : []),
  ];

  const body = () => {
    if (tab === 'chat') return (
      <ChatView me={me} usersById={usersById} people={people} messages={dms} unreadBy={unreadBy}
        open={thread} onOpen={setThread} onBack={() => setThread(null)}
        onSend={onSend} onRetry={onRetry} onReact={onReact} onDelete={onDeleteMessage} onFriends={() => setView('friends')} />
    );
    if (tab === 'friends') return (
      <div className="ab-page">
        <PageHeader title="Freunde" />
        <FriendsView me={me} people={people} onAct={onFriend} onChat={(id) => { setView('chat'); setThread(id); }} />
      </div>
    );
    if (tab === 'admin' && siteAdmin) return (
      <div className="ab-page">
        <PageHeader title="Verwaltung" />
        <div className="ab-seg" role="tablist">
          {[['users', 'Leute'], ['admin', 'Alle Events']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>
          ))}
        </div>
        {view === 'users'
          ? <AdminAllUsers me={me} users={allUsers} onSetRole={onSetUserRole} onDelete={onDeleteUser} onSetApproved={onSetUserApproved} onSetVerified={onSetUserVerified} />
          : <AdminAllEvents events={allEvents} onPick={onPick} onDelete={onDeleteEvent} onToggleActive={onToggleActiveAdmin} />}
      </div>
    );
    return (
      <EventList me={me} memberships={memberships} invites={invites} onPick={onPick}
        onAcceptInvite={onAcceptInvite} onDeclineInvite={onDeclineInvite} onSheet={setSheet} />
    );
  };

  return (
    <>
      <header className={`ab-top ${profileOpen ? 'nav' : ''}`}>
        {profileOpen ? (
          <>
            <button className="ab-top-back" onClick={() => setProfileOpen(false)}><ChevronLeft size={28} strokeWidth={2.4} /><span className="ab-top-back-label">Zurück</span></button>
            <span className="ab-top-title">Profil</span>
          </>
        ) : <span className="lb-brand"><MirrorBall size={28} still /> Boiz</span>}
        <div className="ab-top-right">
          <TopActions me={me} notifUnread={notifUnread} onOpenNotifs={onOpenNotifs} onOpenProfile={profileOpen ? null : () => setProfileOpen(true)} />
        </div>
      </header>
      <NavStack key={tab} onPop={() => setProfileOpen(false)} scrollMemo={scrollMemo} memoPrefix={`lobby-${tab}:`} pages={[
        { key: 'root', title: '', node: body() },
        ...(profileOpen ? [{ key: 'profile', title: 'Profil', node: <div className="ab-page pushed"><ProfileView me={me} onSave={onSaveProfile} onSavePrefs={onSavePrefs} onLogout={onLogout} /></div> }] : []),
      ]} />
      <TabBar view={tab} tabs={tabs} onSelect={(k) => { setProfileOpen(false); setThread(null); setView(k === 'admin' ? 'users' : k); }} />
      {sheet === 'join' && (
        <ModuleSettingsDrawer title="Event beitreten" onClose={() => setSheet(null)}><JoinForm onSubmit={onJoin} /></ModuleSettingsDrawer>
      )}
      {sheet === 'create' && (
        <ModuleSettingsDrawer title="Neues Event" onClose={() => setSheet(null)}><CreateEventForm onSubmit={onCreate} /></ModuleSettingsDrawer>
      )}
    </>
  );
}

function EventList({ me, memberships, invites, onPick, onAcceptInvite, onDeclineInvite, onSheet }) {
  const today = localISODay(new Date());
  const events = memberships.map(m => m.expand?.event).filter(Boolean);
  const day = (ev) => String(ev.date || '').slice(0, 10);
  const end = (ev) => String(ev.endDate || ev.date || '').slice(0, 10);
  const groups = [
    ['Läuft', events.filter(ev => ev.active)],
    ['Kommt noch', events.filter(ev => !ev.active && (!end(ev) || end(ev) >= today)).sort((a, b) => day(a).localeCompare(day(b)))],
    ['Vorbei', events.filter(ev => !ev.active && end(ev) && end(ev) < today).sort((a, b) => day(b).localeCompare(day(a)))],
  ].filter(g => g[1].length);
  return (
    <div className="ab-page">
      <MirrorBall size={70} hang />
      <PageHeader title={`${greeting()}, ${(me.displayName || '').split(' ')[0] || 'du'}`} />
      <PushHint />
      {invites.length > 0 && (
        <section className="ab-section">
          <h2 className="ab-section-title">Einladungen</h2>
          <div className="ab-cards">
            {invites.map(inv => {
              const ev = inv.expand?.event; const by = inv.expand?.invitedBy;
              return (
                <div key={inv.id} className="lb-invite">
                  <span className="lb-invite-name">{ev?.name || 'Event'}</span>
                  <span className="ab-card-sub">{by?.displayName || 'Der Host'} lädt dich ein{ev && formatEventDates(ev) ? ` · ${formatEventDates(ev)}` : ''}</span>
                  <span className="ib-actions">
                    <button className="ab-pill-btn solid" onClick={() => onAcceptInvite(inv)}>Zusagen</button>
                    <button className="ab-pill-btn quiet" onClick={() => onDeclineInvite(inv.id)}>Absagen</button>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {groups.map(([title, list]) => (
        <section key={title} className="ab-section">
          <h2 className="ab-section-title">{title}</h2>
          <div className="ab-cards">
            {list.map(ev => (
              <button key={ev.id} className={`lb-event ${ev.active ? 'live' : ''}`} onClick={() => onPick(ev.id)}>
                <span className="ab-card-main">
                  <span className="lb-event-name">{ev.name}</span>
                  <span className="ab-card-sub">{formatEventDates(ev)}</span>
                </span>
                {ev.active && <span className="lb-live">Live</span>}
              </button>
            ))}
          </div>
        </section>
      ))}
      {events.length === 0 && invites.length === 0 && (
        <div className="ab-empty">
          <div className="ab-empty-emoji">🪩</div>
          <h3>Noch kein Event</h3>
          <p>{isHost(me) ? 'Tritt mit einem Code bei oder leg selbst eins an.' : 'Lass dir vom Host den Code geben oder dich einladen.'}</p>
        </div>
      )}
      <div className="lb-actions">
        <button className="ab-pill-btn" onClick={() => onSheet('join')}><KeyRound size={16} /> Code eingeben</button>
        {isHost(me) && <button className="ab-pill-btn solid" onClick={() => onSheet('create')}><Plus size={17} /> Neues Event</button>}
      </div>
    </div>
  );
}

const ROLES = [['member', 'Gast'], ['host', 'Host'], ['admin', 'Admin']];

function AdminAllUsers({ me, users, onSetRole, onDelete, onSetApproved, onSetVerified }) {
  if (users.length === 0) return <p className="ab-hint">Lädt …</p>;
  const others = users.filter(u => u.id !== me.id).sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
  const pending = others.filter(u => !u.approved && u.role !== 'admin');
  const row = (u) => {
    const waits = !u.approved && u.role !== 'admin';
    return (
      <div key={u.id} className="ad-user">
        <div className="ad-user-top">
          <span className="cv-avatar">{u.emoji || '🙂'}</span>
          <span className="fr-main">
            <span className="fr-name">{u.displayName || u.email}</span>
            {!u.verified && <span className="fr-sub">E-Mail nicht bestätigt</span>}
          </span>
          {waits && <button className="ab-pill-btn solid" onClick={() => onSetApproved(u.id, true)}><Check size={15} /> Freischalten</button>}
          <button className="ab-iconbtn dim" onClick={() => onDelete(u.id)} aria-label={`${u.displayName || u.email} löschen`}><Trash2 size={18} /></button>
        </div>
        {!waits && (
          <div className="ab-seg small" role="radiogroup" aria-label="Rolle">
            {ROLES.map(([r, l]) => (
              <button key={r} role="radio" aria-checked={(u.role || 'member') === r} className={(u.role || 'member') === r ? 'on' : ''}
                onClick={() => (u.role || 'member') !== r && onSetRole(u.id, r)}>{l}</button>
            ))}
          </div>
        )}
        {!u.verified && onSetVerified && <button className="ww-text-btn" onClick={() => onSetVerified(u.id, true)}>E-Mail von Hand bestätigen</button>}
      </div>
    );
  };
  return (
    <div>
      {pending.length > 0 && (<><h2 className="ab-section-title">Wartet auf Freischaltung</h2><div className="ab-group">{pending.map(row)}</div></>)}
      <h2 className="ab-section-title">Alle ({others.length - pending.length})</h2>
      <p className="ab-hint"><Crown size={13} /> Gäste machen bei Events mit, Hosts legen auch welche an, Admins dürfen alles.</p>
      <div className="ab-group">{others.filter(u => !pending.includes(u)).map(row)}</div>
    </div>
  );
}

function AdminAllEvents({ events, onPick, onDelete, onToggleActive }) {
  if (!events.length) return <p className="ab-hint">Noch keine Events.</p>;
  return (
    <div className="ab-cards">
      {events.map(ev => (
        <div key={ev.id} className="ad-event">
          <button className="ab-card-main" onClick={() => onPick(ev.id)}>
            <span className="ab-card-title">{ev.name}</span>
            <span className="ab-card-sub">{[statusLabel(ev), formatEventDates(ev), `Code ${ev.code}`].filter(Boolean).join(' · ')}</span>
          </button>
          <button className="ab-iconbtn" onClick={() => onToggleActive(ev.id, !ev.active)} aria-label={ev.active ? 'Pausieren' : 'Starten'}>{ev.active ? <Pause size={19} /> : <Play size={19} />}</button>
          <button className="ab-iconbtn dim" onClick={() => onDelete(ev.id)} aria-label={`${ev.name} löschen`}><Trash2 size={18} /></button>
        </div>
      ))}
    </div>
  );
}
