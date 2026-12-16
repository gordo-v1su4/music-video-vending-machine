import { test, expect } from 'bun:test';
import { sectionLyrics, extractLyricReference, applyLyricEdits } from './section-lyrics';
import type { TranscriptionJob } from './api';

test('words crossing a boundary stay with their onset; exact boundary starts next card', () => {
  const transcript: NonNullable<TranscriptionJob['result']> = { model:'fixture', durationMs:3000, transcript:'Stay here', wordCount:2, chunks:[], words:[{startMs:900,endMs:1100,text:'Stay',confidence:0.9},{startMs:1000,endMs:1300,text:'here',confidence:0.5}],summary:'',topics:[],intents:[],warnings:[] };
  expect(sectionLyrics({startMs:0,endMs:1000},transcript).text).toBe('Stay');
  expect(sectionLyrics({startMs:1000,endMs:2000},transcript)).toMatchObject({text:'here',needsReview:true});
  expect(sectionLyrics({startMs:2000,endMs:3000},transcript).text).toBe('');
  expect(sectionLyrics({startMs:0,endMs:1000},null).text).toBe('');
});

test('reference import excludes unrelated export metadata and URLs', () => {
  expect(extractLyricReference('Duration: 12\n--- Lyrics ---\nWords to keep\n\nCover Art URL: https://example.test\nraw payload')).toBe('Words to keep');
  expect(extractLyricReference('  Plain lyrics\nsecond line  ')).toBe('Plain lyrics\nsecond line');
});

test('a fixed line replaces its chunk and the words inside it, spread over the same time', () => {
  const transcript: NonNullable<TranscriptionJob['result']> = { model:'fixture', durationMs:10000, transcript:'', wordCount:4,
    chunks:[{startMs:1000,endMs:3000,text:'The sun is well.',confidence:0.6},{startMs:3000,endMs:5000,text:'Hold me tight.',confidence:0.9}],
    words:[{startMs:1000,endMs:1400,text:'The',confidence:0.9},{startMs:1500,endMs:1900,text:'sun',confidence:0.5},{startMs:2000,endMs:2400,text:'is',confidence:0.9},{startMs:2500,endMs:2900,text:'well.',confidence:0.4},{startMs:3000,endMs:3500,text:'Hold',confidence:0.9}],
    summary:'', topics:[], intents:[], warnings:[] };
  const fixed = applyLyricEdits(transcript, [{ assetId:'a', startMs:1000, text:'The walls close in.' }]);
  expect(fixed?.chunks[0]).toMatchObject({ text:'The walls close in.', confidence:1 });
  expect(fixed?.chunks[1]?.text).toBe('Hold me tight.');
  expect(fixed?.words?.map(w => w.text)).toEqual(['The','walls','close','in.','Hold']);
  expect(fixed?.words?.[0]?.startMs).toBe(1000);
  expect(fixed?.words?.[3]?.endMs ?? Infinity).toBeLessThanOrEqual(3000);
  expect(sectionLyrics({startMs:0,endMs:3000}, fixed)).toMatchObject({ text:'The walls close in.', needsReview:false });
  expect(applyLyricEdits(transcript, [])).toBe(transcript);
  expect(applyLyricEdits(null, [{ assetId:'a', startMs:1000, text:'x' }])).toBeNull();
});
