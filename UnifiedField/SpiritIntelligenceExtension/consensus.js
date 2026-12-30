export function normalizeVote(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().normalize("NFC");
}
export function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonicalize(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
export function decideConsensus(votes, quorum = 2) {
  if (!Array.isArray(votes) || !Number.isInteger(quorum) || quorum < 1) throw new TypeError("invalid_consensus_input");
  const grouped = new Map();
  for (const vote of votes) {
    const text = normalizeVote(vote?.text);
    if (!text || typeof vote?.agent !== "string" || !vote.agent) continue;
    const key = text;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(vote.agent);
  }
  const ranked = [...grouped.entries()].map(([text, agents]) => ({ text, agents: [...new Set(agents)].sort() }))
    .sort((a, b) => b.agents.length - a.agents.length || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  const winner = ranked[0];
  if (!winner || winner.agents.length < quorum) {
    return { status: "NO_QUORUM", quorum, voteCount: votes.length, candidates: ranked, decision: null };
  }
  return { status: "CONSENSUS", quorum, voteCount: votes.length, candidates: ranked, decision: winner.text, supporters: winner.agents };
}
