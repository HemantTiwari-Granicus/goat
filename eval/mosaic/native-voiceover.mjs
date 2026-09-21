#!/usr/bin/env node
/** Bounded launcher and fail-closed assessor for one Safari/VoiceOver sample. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const IDENTITY = ['url', 'fixture', 'candidateCommit', 'buildFingerprint', 'requirementHash', 'inputSource'];
const ACTIONS = new Set(['move-right', 'press-escape', 'read-current-item']);
const script = resolve(dirname(fileURLToPath(import.meta.url)), 'native-voiceover.applescript');
const nonBlank = value => typeof value === 'string' && value.trim() !== '';
const hashFile = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const equalJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

/** A receipt is accepted only when its embedded observation equals its sibling raw artifact. */
export function assessNativeVoiceOverReceipt(receipt, expected) {
  const reasons = [];
  const raw = receipt?.observation;
  if (receipt?.schemaVersion !== 2 || receipt?.kind !== 'native-voiceover-receipt') reasons.push({ code: 'invalid-receipt', detail: 'expected schema v2 receipt' });
  if (raw?.schemaVersion !== 1 || raw?.kind !== 'native-voiceover-capture') reasons.push({ code: 'invalid-raw-observation', detail: 'expected AppleScript raw capture v1' });
  if (!nonBlank(receipt?.artifactRef) || !/^[a-f0-9]{64}$/.test(receipt?.artifactSha256 ?? '')) reasons.push({ code: 'missing-artifact-binding', detail: 'raw sibling path and hash required' });
  else try {
    const persisted = JSON.parse(readFileSync(receipt.artifactRef, 'utf8'));
    if (hashFile(receipt.artifactRef) !== receipt.artifactSha256) reasons.push({ code: 'artifact-mismatch', detail: 'raw hash differs' });
    if (!equalJson(persisted, raw)) reasons.push({ code: 'artifact-content-mismatch', detail: 'receipt observation differs from raw artifact' });
  } catch (error) { reasons.push({ code: 'artifact-unavailable', detail: String(error) }); }
  for (const key of IDENTITY) {
    const supplied = raw?.identity?.supplied?.[key];
    if (!nonBlank(supplied) || !nonBlank(expected?.identity?.[key])) reasons.push({ code: 'missing-identity', detail: `${key} required` });
    else if (supplied !== expected.identity[key]) reasons.push({ code: 'identity-mismatch', detail: `${key} differs from selected request` });
  }
  if (raw?.identity?.measured?.safariUrl !== expected?.identity?.url) reasons.push({ code: 'measured-url-mismatch', detail: 'front Safari URL mismatched' });
  if (!nonBlank(raw?.environment?.measured?.os) || !nonBlank(raw?.environment?.measured?.safari) || !nonBlank(raw?.environment?.measured?.voiceOver)) reasons.push({ code: 'missing-measured-environment', detail: 'measured OS/Safari/VO versions required' });
  if (nonBlank(raw?.error)) reasons.push({ code: 'native-unavailable', detail: raw.error });
  const cap = raw?.capture;
  if (!ACTIONS.has(cap?.action)) reasons.push({ code: 'unsupported-action', detail: 'action is outside runner contract' });
  if (cap?.phase === 'cursor-readback') reasons.push({ code: 'readback-is-not-action-speech', detail: 'deliberate readback cannot substitute for action speech' });
  if (cap?.phase !== 'natural-action' && cap?.phase !== 'cursor-readback') reasons.push({ code: 'unknown-capture-phase', detail: 'capture phase unknown' });
  if (!nonBlank(cap?.before?.phrase) || !nonBlank(cap?.after?.phrase)) reasons.push({ code: 'empty-phrase', detail: 'empty phrase is unmeasured' });
  else if (cap.before.phrase === cap.after.phrase) reasons.push({ code: 'ambiguous-stale-phrase', detail: 'equal last phrase cannot establish fresh output' });
  if (!nonBlank(cap?.after?.cursorText) || !Array.isArray(cap?.after?.cursorBounds) || cap.after.cursorBounds.length !== 4) reasons.push({ code: 'missing-cursor', detail: 'actual cursor text/bounds required' });
  else if (cap.expectedCursorToken !== expected?.cursorToken || !nonBlank(expected?.cursorToken) || !cap.after.cursorText.includes(expected.cursorToken)) reasons.push({ code: 'wrong-cursor', detail: 'cursor does not identify selected control' });
  else if (!cap.after.phrase.includes(expected.cursorToken)) reasons.push({ code: 'uncorrelated-phrase', detail: 'last phrase does not identify the selected cursor control' });
  const measured = reasons.length === 0;
  return { disposition: measured ? 'sampled-review-required' : 'unmeasured', certifies: measured ? ['sampled-voiceover-cursor-observation'] : [], doesNotCertify: ['natural-action-speech', 'whole-ticket-ready', 'qe-verdict', 'speech-from-explicit-readback'], reasons, receipt: measured ? receipt : undefined };
}

/** Only this launch path may create receipts; arbitrary --receipt inputs are not a CLI mode. */
export function launchCapture(request, outputDir, run = execFileSync) {
  if (!ACTIONS.has(request?.action) || !nonBlank(request?.cursorToken)) throw new Error('request requires bounded action and cursorToken');
  for (const key of IDENTITY) if (!nonBlank(request?.identity?.[key])) throw new Error(`request identity.${key} is required`);
  if (!nonBlank(request?.sessionId) || !nonBlank(request?.captureId) || !Number.isInteger(request?.sequence) || request.sequence < 1) throw new Error('request requires sessionId, captureId, positive sequence');
  mkdirSync(outputDir, { recursive: true });
  const rawPath = resolve(outputDir, `${request.captureId}.raw.json`);
  const args = [request.sessionId, request.captureId, String(request.sequence), ...IDENTITY.map(key => request.identity[key]), request.cursorToken, request.action, 'native-voiceover-v1'];
  const raw = JSON.parse(run('/usr/bin/osascript', [script, ...args], { encoding: 'utf8', timeout: 12000 }));
  writeFileSync(rawPath, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  const receipt = { schemaVersion: 2, kind: 'native-voiceover-receipt', artifactRef: rawPath, artifactSha256: hashFile(rawPath), observation: raw };
  const receiptPath = resolve(outputDir, `${request.captureId}.receipt.json`);
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
  return { rawPath, receiptPath, receipt };
}

export function parseCliArgs(argv) {
  if (argv.length !== 4 || argv[0] !== '--capture' || argv[2] !== '--out') throw new Error('usage: node eval/mosaic/native-voiceover.mjs --capture <request.json> --out <evidence-dir>');
  return { requestPath: argv[1], outputDir: argv[3] };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { const { requestPath, outputDir } = parseCliArgs(process.argv.slice(2)); process.stdout.write(`${JSON.stringify(launchCapture(JSON.parse(readFileSync(requestPath, 'utf8')), outputDir), null, 2)}\n`); }
  catch (error) { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 2; }
}
