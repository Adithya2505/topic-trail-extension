import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesLanguage, titleLanguage } from '../lib/language.js';
import { recommend } from '../lib/recommend.js';

test('declared audio language overrides misleading title text and supports regional tags', () => {
  assert.equal(matchesLanguage({ title: 'How neural networks are explained', audioLanguage: 'hi-IN' }, 'en'), false);
  assert.equal(matchesLanguage({ title: 'न्यूरल नेटवर्क', audioLanguage: 'en-US' }, 'en'), true);
});
test('simple title clues recognize scripts and common Hindi in Latin letters', () => {
  assert.equal(titleLanguage('न्यूरल नेटवर्क कैसे काम करता है'), 'hi');
  assert.equal(titleLanguage('Neural network kya hai aur kaise seekhe'), 'hi');
  assert.equal(titleLanguage('ニューラルネットワークの説明'), 'ja');
  assert.equal(matchesLanguage({ title: 'न्यूरल नेटवर्क कैसे काम करता है' }, 'en'), false);
});
test('unknown titles stay eligible rather than claiming verified speech', () => {
  assert.equal(titleLanguage('XGBoost 101'), null);
  assert.equal(matchesLanguage({ title: 'XGBoost 101' }, 'en'), true);
});
test('language preference is applied to favourite channels too', () => {
  const videos = [
    { id: 'a', title: 'Neural networks', channelId: 'fav', seconds: 900, relevanceIndex: 0, audioLanguage: 'hi' },
    { id: 'b', title: 'Neural networks', seconds: 900, relevanceIndex: 1, audioLanguage: 'en' },
  ];
  assert.deepEqual(recommend(videos, { topic: 'Neural networks', language: 'en' }, 5, [{ id: 'fav' }]).map(v => v.id), ['b']);
});
