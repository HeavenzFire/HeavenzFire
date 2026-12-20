'use strict';
const CANDIDATES = Object.freeze([
  { id:'website-reliability-recovery', name:'Website reliability & customer-journey recovery review', setupHours:14, buyerClarity:5, salesCycle:4, complianceRisk:2, automationAtConcurrency1:4, pricePotential:3, existingAssets:5 },
  { id:'security-evidence-review', name:'Security evidence review', setupHours:18, buyerClarity:4, salesCycle:3, complianceRisk:4, automationAtConcurrency1:3, pricePotential:4, existingAssets:4 },
  { id:'pbpk-reproducibility', name:'PBPK reproducibility', setupHours:30, buyerClarity:3, salesCycle:2, complianceRisk:5, automationAtConcurrency1:2, pricePotential:5, existingAssets:4 },
  { id:'registry-plugin', name:'Registry/plugin distribution', setupHours:28, buyerClarity:3, salesCycle:2, complianceRisk:2, automationAtConcurrency1:5, pricePotential:2, existingAssets:4 }
]);
function scoreCandidate(c) {
  const setup = Math.max(1, 20 - c.setupHours / 2);
  const score = setup * 1.2 + c.buyerClarity * 5 + c.salesCycle * 4 + (6-c.complianceRisk) * 5 + c.automationAtConcurrency1 * 4 + c.pricePotential * 3 + c.existingAssets * 5;
  return { ...c, score: Number(score.toFixed(2)) };
}
function rankCandidates(candidates=CANDIDATES) {
  return candidates.map(scoreCandidate).sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
}
module.exports = { CANDIDATES, scoreCandidate, rankCandidates };
