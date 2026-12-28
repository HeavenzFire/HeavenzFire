'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const { classifyGitHubRepositoryResponse }=require('./github-access.cjs');
test('authenticated GitHub repository response is accessible only for exact full name',()=>{
 const result=classifyGitHubRepositoryResponse({status:200,body:{full_name:'HeavenzFire/HeavenzFire'}},{expectedFullName:'HeavenzFire/HeavenzFire',authenticated:true});
 assert.deepEqual(result,{status:'accessible',accessible:true,authenticated:true,repository:'HeavenzFire/HeavenzFire'});
});
test('GitHub 404 is reported as inaccessible without claiming public nonexistence',()=>{
 const result=classifyGitHubRepositoryResponse({status:404,body:{message:'Not Found'}},{expectedFullName:'HeavenzFire/HeavenzFire',authenticated:true});
 assert.equal(result.status,'not_found');assert.equal(result.accessible,false);assert.equal(result.reason,'github_404_not_found_or_private');
});
test('GitHub authentication and transient failures remain distinct abstentions',()=>{
 assert.equal(classifyGitHubRepositoryResponse({status:401},{expectedFullName:'HeavenzFire/HeavenzFire'}).status,'unauthenticated');
 assert.equal(classifyGitHubRepositoryResponse({status:403},{expectedFullName:'HeavenzFire/HeavenzFire',authenticated:true}).status,'forbidden');
 assert.equal(classifyGitHubRepositoryResponse({status:503},{expectedFullName:'HeavenzFire/HeavenzFire',authenticated:true}).status,'abstain');
});
