// Sample studio: answers the coordinator's /api/v1 routes in the browser with one sample project, so the
// studio can be opened and checked without the coordinator, Convex or RustFS.
// Development only. The dev server loads it when the address has ?sample; production builds never include it.
// It saves nothing: changes are refused with a clear message.
import type { AnalysisJob, Asset, Project } from '../api';
import { analyze, DURATION_MS, encodeWav, PARTS, SAMPLE_RATE, synthesize } from './song';

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const ASSET_ID = '00000000-0000-4000-8000-000000000002';
const NOW = '2026-12-11T00:00:00Z';

function build() {
  const samples = synthesize();
  const wav = encodeWav(samples);
  const result = analyze(samples);
  const asset: Asset = {
    id: ASSET_ID, projectId: PROJECT_ID, name: 'Sample song — 132 BPM.wav', mediaType: 'audio/wav',
    durationMs: DURATION_MS, sha256: 'sample', sizeBytes: wav.byteLength, createdAt: NOW,
    url: `/api/v1/projects/${PROJECT_ID}/assets/${ASSET_ID}/content`,
  };
  const project: Project = {
    id: PROJECT_ID, name: 'Sample song', createdAt: NOW, updatedAt: NOW, revision: 1,
    treatment: 'Sample treatment. A figure crosses a night city as the song builds; the chorus opens onto the rooftops.',
    master: { assetId: ASSET_ID, durationMs: DURATION_MS, approved: true },
    sections: result.sections.map((s, i) => ({
      id: `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`, name: s.label, startMs: s.startMs, endMs: s.endMs,
      intent: PARTS[i].label === 'chorus' ? 'Open up: wide shots, faster cuts.' : '',
    })),
    breaks: [], references: [], revisions: [], shots: [], lyrics: null,
  };
  const job: AnalysisJob = { id: '00000000-0000-4000-8000-000000000003', assetId: ASSET_ID, sha256: 'sample', status: 'completed', stage: 'done', updatedAt: NOW, result };
  return { wav, asset, project, job };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function installSampleStudio() {
  const sample = build();
  const realFetch = window.fetch.bind(window);
  const sampleFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
    const at = url.pathname.indexOf('/api/v1/');
    if (at < 0) return realFetch(input, init);
    const path = url.pathname.slice(at + '/api/v1'.length);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const project = `/projects/${PROJECT_ID}`;
    if (method !== 'GET') return json({ error: 'The sample studio does not save changes. Connect your studio server to edit.' }, 400);
    switch (path) {
      case '/health': return json({ status: 'ok', sessionRequired: false, mode: 'sample' });
      case '/sessions/current': return json(null);
      case '/projects': return json([sample.project]);
      case project: return json(sample.project);
      case `${project}/assets`: return json([sample.asset]);
      case `${project}/assets/${ASSET_ID}/analysis`: return json(sample.job);
      case `${project}/assets/${ASSET_ID}/transcription`: return json(null);
      case `${project}/assets/${ASSET_ID}/content`: return new Response(sample.wav.slice(0), { headers: { 'Content-Type': 'audio/wav' } });
      default: return json({ error: 'Not available in the sample studio.' }, 404);
    }
  };
  window.fetch = Object.assign(sampleFetch, { preconnect: () => {} }) as typeof fetch;
  console.info(`Sample studio: ${PARTS.length} parts, ${(DURATION_MS / 1000).toFixed(0)} s at ${SAMPLE_RATE} Hz. Nothing is saved.`);
}
