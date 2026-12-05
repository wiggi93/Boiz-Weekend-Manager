/// <reference path="../pb_data/types.d.ts" />

// Shared challenge state machine step, required from challenges.pb.js after
// each challenge_votes write. Keep the median/majority math in sync with
// ChallengesView in src/App.jsx.

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function afterVote(app, vote) {
  const chal = app.findRecordById("challenges", vote.get("challenge"));
  if (chal.get("group") || chal.get("secret")) return;
  const status = String(chal.get("status") || "");
  if (status !== "voting" && status !== "judging") return;

  const lib = require(`${__hooks}/push_lib.js`);
  const eventId = chal.get("event");
  const toUser = chal.get("toUser");
  const fromUser = chal.get("fromUser");
  const eligible = lib.eventMemberIds(app, eventId, null).filter((id) => id !== toUser);
  if (!eligible.length) return;
  const majority = Math.floor(eligible.length / 2) + 1;
  const votes = app.findRecordsByFilter("challenge_votes", `challenge = "${chal.id}"`, "", 500, 0)
    .filter((v) => eligible.indexOf(v.get("voter")) !== -1);
  const nameOf = (id) => { try { return app.findRecordById("users", id).get("displayName") || "Jemand"; } catch (_) { return "Jemand"; } };
  const url = `/?event=${eventId}&goto=challenges&challenge=${chal.id}`;
  const text = chal.get("text") || "";

  if (status === "voting") {
    const pts = votes.filter((v) => v.get("phase") === "points").map((v) => Number(v.get("points")) || 0).filter((n) => n > 0);
    if (pts.length < majority) return;
    const reward = median(pts) || Number(chal.get("reward")) || 1;
    chal.set("reward", reward);
    chal.set("status", "open");
    app.save(chal);
    lib.notify(app, {
      users: [toUser], event: eventId, category: "challenge",
      title: `🎯 Los geht's — ${reward} Punkte`,
      body: `Die Gruppe hat entschieden: „${text}" ist ${reward} Punkte wert. Melde dich, wenn du's geschafft hast.`,
      url, tag: `chal-${chal.id}`,
    });
    return;
  }

  // judging
  const verdicts = votes.filter((v) => v.get("phase") === "done");
  const yes = verdicts.filter((v) => v.get("verdict") === "done").length;
  const no = verdicts.filter((v) => v.get("verdict") === "failed").length;
  let result = null;
  if (yes >= majority) result = "done";
  else if (no >= majority) result = "failed";
  else if (verdicts.length >= eligible.length) result = yes > no ? "done" : "failed";
  if (!result) return;
  chal.set("status", result);
  app.save(chal);
  const reward = Number(chal.get("reward")) || 0;
  lib.notify(app, {
    users: [toUser], event: eventId, category: "challenge",
    title: result === "done" ? `🏆 +${reward} Punkte!` : "❌ Zählt nicht",
    body: result === "done" ? `Die Gruppe sagt: „${text}" geschafft.` : `Die Gruppe sagt: „${text}" zählt nicht.`,
    url, tag: `chal-${chal.id}`,
  });
  if (fromUser && fromUser !== toUser) {
    lib.notify(app, {
      users: [fromUser], event: eventId, category: "challenge",
      title: result === "done" ? `✅ ${nameOf(toUser)} hat's geschafft` : `❌ ${nameOf(toUser)} ist gescheitert`,
      body: `„${text}"`,
      url, tag: `chalres-${chal.id}`,
    });
  }
}

module.exports = { afterVote, median };
