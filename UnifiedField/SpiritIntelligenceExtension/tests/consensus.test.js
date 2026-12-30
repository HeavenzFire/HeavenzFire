import test from "node:test";
import assert from "node:assert/strict";
import { canonicalize, decideConsensus } from "../consensus.js";
test("canonicalization sorts object keys deterministically",()=>assert.equal(canonicalize({z:1,a:{b:2,a:1}}),'{"a":{"a":1,"b":2},"z":1}'));
test("consensus requires configured quorum",()=>assert.equal(decideConsensus([{agent:"local",text:"yes"}],2).status,"NO_QUORUM"));
test("same normalized answer reaches deterministic consensus",()=>{const votes=[{agent:"gpt",text:"safe   answer"},{agent:"local",text:"safe answer"},{agent:"grok",text:"other"}];const a=decideConsensus(votes,2),b=decideConsensus(votes,2);assert.deepEqual(a,b);assert.equal(a.status,"CONSENSUS");assert.equal(a.decision,"safe answer");});
test("tie breaks lexicographically, independent of input order",()=>{const a=decideConsensus([{agent:"b",text:"z"},{agent:"a",text:"a"}],1);const b=decideConsensus([{agent:"a",text:"a"},{agent:"b",text:"z"}],1);assert.equal(a.decision,b.decision);});
test("duplicate agent votes count once",()=>assert.equal(decideConsensus([{agent:"x",text:"ok"},{agent:"x",text:"ok"}],2).status,"NO_QUORUM"));
test("empty and malformed votes are excluded",()=>assert.equal(decideConsensus([{agent:"",text:"ok"},{agent:"x",text:"  "}],1).status,"NO_QUORUM"));
