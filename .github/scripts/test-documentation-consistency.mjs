#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { MUTATION_SUITES } from './lib/mutation-suites.mjs';
import { digestExampleArtifacts } from './lib/example-artifact-digest.mjs';
import { displayArgs, transcriptFromCapture } from './capture-onboarding.mjs';
import {
  findBrokenLocalMarkdownLinks,
  findStaleEvergreenVersions,
  validateAuditDocumentation,
  validateLifecycleClaims,
  validateRequiredCommands
} from './lib/documentation-consistency.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('manual example digest ignores installed strategy guide but still protects canonical artifacts and user docs', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-example-digest-'));
  try {
    await fs.mkdir(path.join(tmp, '.qa-ai/docs'), { recursive: true });
    await fs.mkdir(path.join(tmp, '.qa-ai/output'), { recursive: true });
    await fs.mkdir(path.join(tmp, '.qa-ai/features/functional'), { recursive: true });
    const output = path.join(tmp, '.qa-ai/output/normalized-requirements.md');
    const feature = path.join(tmp, '.qa-ai/features/functional/one.feature');
    const userDoc = path.join(tmp, '.qa-ai/docs/team-guide.md');
    for (const file of [output, feature, userDoc]) await fs.writeFile(file, 'original');
    const baseline = await digestExampleArtifacts(tmp);
    await fs.writeFile(path.join(tmp, '.qa-ai/docs/test-strategy-guide.md'), 'installed framework guide');
    assert.equal(await digestExampleArtifacts(tmp), baseline);
    for (const file of [output, feature, userDoc]) {
      await fs.writeFile(file, 'changed');
      assert.notEqual(await digestExampleArtifacts(tmp), baseline);
      await fs.writeFile(file, 'original');
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('strategy planning stays in existing expansion epics without claiming implementation or waiving release gates', async () => {
  const plan = await fs.readFile(path.join(repoRoot, 'tasks/PRODUCT-STRATEGY-INCORPORATION.md'), 'utf8');
  const snapshot = await fs.readFile(path.join(repoRoot, 'tasks/IMPLEMENTATION-STATUS.md'), 'utf8');
  const ids = [...plan.matchAll(/^## (TASK-P(?:3|5)-\d{3}) /gm)].map((match) => match[1]);
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
  assert.equal((plan.match(/^\*\*Status:\*\* In validation$/gm) || []).length, 8);
  for (const id of ids) {
    const section = plan.split(`## ${id} `)[1].split('\n## ')[0];
    for (const field of ['**Owner:**', '**Depends on:**', '**Acceptance and tests:**', '**Documentation:**']) {
      assert.ok(section.includes(field), `${id}: ${field}`);
    }
  }
  assert.match(plan, /not new blockers for the current RC/);
  assert.match(plan, /0\/8 tasks Done/);
  assert.match(plan, /independent semantic evaluation/);
  const acceptance = await fs.readFile(path.join(repoRoot, 'tasks/FINAL-ACCEPTANCE.md'), 'utf8');
  assert.match(acceptance, /Development regressions are not postponed/);
  assert.match(acceptance, /does not waive the minimum soak/);
  assert.match(snapshot, /not “37% of the code implemented”/);
  for (const name of ['ROADMAP.md', 'tasks/README.md', 'tasks/EPIC-16-pilots-and-metrics.md']) {
    const content = await fs.readFile(path.join(repoRoot, name), 'utf8');
    assert.ok(content.includes('PRODUCT-STRATEGY-INCORPORATION.md'), name);
  }
});

test('strategy user guides preserve advisory semantics, privacy and final acceptance in both languages', async () => {
  for (const language of ['', '.es']) {
    const guide = await fs.readFile(path.join(repoRoot, `docs/qa-ai/test-strategy${language}.md`), 'utf8');
    for (const phrase of [
      'analyze-test-strategy.mjs',
      '--maintenance',
      '--results',
      'test:strategy-analysis',
      'test:strategy-evaluation',
      'review-test-strategy.mjs',
      '--plan',
      '--reviews',
      'FINAL-ACCEPTANCE.md'
    ])
      assert.ok(guide.includes(phrase), phrase);
  }
  const guide = await fs.readFile(path.join(repoRoot, '.qa-ai/docs/test-strategy-guide.md'), 'utf8');
  for (const phrase of [
    'pending-decision',
    'not semantic deduplication',
    'not confirmed flakiness',
    'Missing/shallow history',
    'does not assess',
    'Author names, emails and commit messages are not collected'
  ])
    assert.ok(guide.includes(phrase), phrase);
});

test('maintenance investigation guides preserve ambiguity, shared-file and no-causality boundaries', async () => {
  for (const file of [
    '.qa-ai/docs/test-strategy-guide.md',
    'docs/qa-ai/test-strategy.md',
    'docs/qa-ai/test-strategy.es.md'
  ]) {
    const guide = await fs.readFile(path.join(repoRoot, file), 'utf8');
    for (const phrase of ['investigation', 'causesInferred: false', 'automaticActions: false', 'TASK-P5-001']) {
      assert.ok(guide.includes(phrase), `${file}: ${phrase}`);
    }
  }
  const guide = await fs.readFile(path.join(repoRoot, '.qa-ai/docs/test-strategy-guide.md'), 'utf8');
  for (const phrase of [
    'ambiguousObservationIds',
    'missingTestIds',
    'not-collected',
    'never summed',
    'requires-review'
  ]) {
    assert.ok(guide.includes(phrase), phrase);
  }
});

test('supplied strategy reviews remain hash-bound diagnostics rather than fabricated independent acceptance', async () => {
  const guide = await fs.readFile(path.join(repoRoot, '.qa-ai/docs/test-strategy-guide.md'), 'utf8');
  for (const phrase of [
    'planSha256',
    'baselineSha256',
    'candidateSha256',
    'oracleCorrectness',
    'recorded-retain',
    'acceptanceGranted: false',
    'Hashes are not signatures',
    'case-insensitively',
    '16 MiB',
    'not generate them'
  ])
    assert.ok(guide.includes(phrase), phrase);
  const plan = JSON.parse(
    await fs.readFile(path.join(repoRoot, '.qa-ai/templates/strategy-review-plan.template.json'), 'utf8')
  );
  assert.equal(plan.kind, 'strategy-review-plan');
  const records = JSON.parse(
    await fs.readFile(path.join(repoRoot, '.qa-ai/templates/strategy-review-records.template.json'), 'utf8')
  );
  assert.deepEqual(records.reviews, [], 'Templates must not invent reviewers or approval.');
});

test('mutation docs retain target scope and distinguish bounded diagnostics from release gates', async () => {
  const architecture = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/architecture.md'), 'utf8');
  const ci = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/ci-observability.md'), 'utf8');
  for (const target of Object.keys(MUTATION_SUITES)) assert.ok(ci.includes(target));
  assert.match(ci, /30-minute mutation-step timeout/);
  assert.match(ci, /35-minute job timeout/);
  assert.match(ci, /no minimum mutation-score gate/);
  assert.match(ci, /test:mutation-config/);
  assert.match(architecture, /not a current score/);
  assert.match(architecture, /full validator suite remains in normal CI/);
});

test('release recovery documents verification-only retries and reviewed traceability artifacts', async () => {
  const release = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/release-checklist.md'), 'utf8');
  const ci = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/ci-observability.md'), 'utf8');
  for (const name of ['rc-post-publish.yml', 'stable-post-publish.yml']) {
    assert.ok(release.includes(name));
    assert.ok(ci.includes(name));
  }
  assert.match(release, /Do not rerun the publish job/);
  assert.match(release, /20 times/);
  assert.match(ci, /updated-traceability-matrix/);
  assert.match(ci, /never commits or pushes directly/);
  assert.match(ci, /required approval but was not approved before it expired/);
});

test('onboarding manuals use compact config and explain scenario layout rather than the pre-npm product', async () => {
  for (const name of ['terminal-setup-and-maintenance.md', 'workflow.md', 'implementation-guide-for-codex.md']) {
    const content = await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8');
    for (const phrase of ['.qa-ai/qa-ai.config.yaml', 'one-per-file', 'multiple-per-file']) {
      assert.ok(content.includes(phrase), `${name}: ${phrase}`);
    }
    assert.doesNotMatch(
      content,
      /All seven steps|The first version is folder-copy based|must.*later migrated to an npm CLI/
    );
  }
});

test('capture displays quoted arguments and preserves diagnostics without inventing agent evidence', () => {
  assert.equal(displayArgs(['--note', 'RF-101 approved']), '--note "RF-101 approved"');
  const markdown = transcriptFromCapture({
    sourceCommit: 'abc123',
    node: 'v24',
    commands: [
      {
        id: 'invalid',
        command: 'qa-flowkit run check --json',
        exitCode: 1,
        selectedFields: true,
        stdout: '{"ok":false,"phaseId":"gherkin","diagnostics":"Missing @manual"}',
        stderr: ''
      }
    ]
  });
  for (const phrase of [
    'Missing @manual',
    'Exit code: 1',
    'fixture replay',
    'not the npm registry',
    'selected actual fields'
  ]) {
    assert.ok(markdown.includes(phrase), phrase);
  }
});

test('quick starts keep terminal installation separate from in-model slash commands in both languages', async () => {
  for (const name of ['getting-started.md', 'getting-started.es.md']) {
    const content = await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8');
    assert.match(content, /Node\.js 22\.18\+/);
    for (const command of [
      '/qa-init',
      '/qa-init --qa-context qa-ai-knowledge',
      '/qa-doctor',
      '/qa-help',
      '/qa-full-flow',
      '/qa-status'
    ]) {
      assert.ok(content.includes(command), `${name}: ${command}`);
    }
    const shellBlocks = [...content.matchAll(/```bash\n([\s\S]*?)```/g)];
    assert.equal(shellBlocks.length, 1, `${name}: only installation belongs in the terminal`);
    assert.equal(shellBlocks[0][1].trim(), 'npx qa-flowkit');
    assert.doesNotMatch(content, /node \.qa-ai\/scripts\/|npx qa-flowkit (?:doctor|run|validate-target)/);
    assert.match(content, /terminal-setup-and-maintenance\.md/);
  }
  for (const [name, heading] of [
    ['README.md', '## Five-Minute Start'],
    ['README.es.md', '## Inicio En Cinco Minutos']
  ]) {
    const content = await fs.readFile(path.join(repoRoot, name), 'utf8');
    const quickStart = content.split(heading)[1].split('## Demo')[0];
    assert.doesNotMatch(quickStart, /node \.qa-ai\/scripts\/|npx qa-flowkit (?:doctor|run|validate-target)/);
    assert.match(quickStart, /\/qa-init --qa-context qa-ai-knowledge/);
  }
});

test('agent-first storyboard only installs in the terminal and uses real slash commands thereafter', async () => {
  const data = JSON.parse(await fs.readFile(path.join(repoRoot, 'docs/qa-ai/agent-first-storyboard.v1.json'), 'utf8'));
  assert.equal(data.kind, 'illustrated-agent-first-tutorial');
  assert.equal(data.liveModelSession, false);
  const record = JSON.parse(await fs.readFile(path.join(repoRoot, 'docs/qa-ai/demo.v1.json'), 'utf8'));
  assert.equal(record.replacementTutorial.status, 'approved');
  assert.equal(record.humanValidation.tutorialReview, 'approved_by_user');
  assert.equal(record.recordedMedia.kind, data.kind);
  assert.equal(record.recordedMedia.liveModelSession, false);
  assert.deepEqual(record.recordedMedia.audioLanguages, ['es-ES', 'en-US']);
  const video = await fs.readFile(path.join(repoRoot, record.recordedMedia.path));
  assert.equal(createHash('sha256').update(video).digest('hex'), record.recordedMedia.sha256);
  for (const locale of ['es', 'en']) {
    const captions = await fs.readFile(path.join(repoRoot, record.recordedMedia.captions[locale]), 'utf8');
    assert.equal((captions.match(/ --> /g) || []).length, data.scenes.length);
    for (const scene of data.scenes) assert.ok(captions.includes(scene.narration[locale]), `${scene.id}/${locale}`);
  }
  assert.ok(await fs.stat(path.join(repoRoot, record.recordedMedia.attribution)));
  assert.equal(record.replacementTutorial.liveModelSession, false);
  assert.equal(record.replacementTutorial.durationSeconds, data.durationSeconds);
  assert.deepEqual(record.replacementTutorial.audioLanguages, ['es', 'en']);
  assert.match(record.replacementTutorial.voices.es, /es_ES-sharvard-medium, speaker F/);
  assert.match(record.replacementTutorial.voices.en, /af_heart/);
  assert.equal(
    data.scenes.reduce((sum, scene) => sum + scene.duration, 0),
    data.durationSeconds
  );
  assert.ok(data.durationSeconds <= 120);
  assert.deepEqual(data.scenes[0].commands, ['npx qa-flowkit']);
  for (const [index, scene] of data.scenes.entries()) {
    assert.equal(scene.surface, index === 0 ? 'terminal' : 'model-cli');
    for (const locale of ['es', 'en']) {
      assert.ok(scene.title[locale] && scene.notes[locale].length && scene.narration[locale], `${scene.id}/${locale}`);
    }
    if (index === 0) continue;
    for (const command of scene.commands) {
      const name = command.split(' ')[0];
      assert.match(name, /^\/qa-[a-z-]+$/);
      assert.ok(await fs.stat(path.join(repoRoot, '.qa-ai/adapters/shared/commands', `${name.slice(1)}.md`)));
    }
  }
});

test('published tutorial preserves approved agent-first guidance without live-model claims', async () => {
  const script = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/demo-script.md'), 'utf8');
  for (const phrase of [
    'Node.js 22.18+',
    'illustrated tutorial',
    '/qa-init --qa-context qa-ai-knowledge',
    'agent-first-storyboard.v1.json'
  ])
    assert.ok(script.includes(phrase), phrase);
  assert.doesNotMatch(script, /Node.js 20\+|validatedFiles/);
  const demo = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/demo.md'), 'utf8');
  assert.match(demo, /user-approved bilingual illustrated tutorial/);
  for (const [name, phrase] of [
    ['README.md', 'bilingual illustrated tutorial'],
    ['README.es.md', 'tutorial ilustrado bilingüe']
  ]) {
    assert.ok((await fs.readFile(path.join(repoRoot, name), 'utf8')).includes(phrase), name);
  }
  for (const [locale, phrase] of [
    ['en', 'Bilingual'],
    ['es', 'bilingüe']
  ]) {
    const content = JSON.parse(await fs.readFile(path.join(repoRoot, `docs/site/content.${locale}.json`), 'utf8'));
    assert.ok(content.demo.eyebrow.includes(phrase), locale);
  }
  const instructions = await fs.readFile(
    path.join(repoRoot, 'docs/qa-ai/media/regenerate-rf101-video-prompt.md'),
    'utf8'
  );
  assert.match(instructions, /render-agent-first-demo\.py --storyboard/);
  assert.doesNotMatch(instructions, /### Nuevo guion|Node.js 20\+/);
  const renderer = await fs.readFile(path.join(repoRoot, '.github/scripts/render-agent-first-demo.py'), 'utf8');
  for (const phrase of [
    '--storyboard',
    'exist_ok=False',
    'No live model session',
    'text overflow',
    'Narration too long',
    'language=spa',
    'language=eng',
    '--narration-dir',
    'Narration hash mismatch'
  ])
    assert.ok(renderer.includes(phrase), phrase);
  assert.doesNotMatch(renderer, /SpeechSynthesizer|SPEECH_SCRIPT/);
  const synthesizer = await fs.readFile(path.join(repoRoot, '.github/scripts/synthesize-agent-first-audio.py'), 'utf8');
  for (const phrase of ['es_ES', 'sharvard', 'speaker_id_map', '"F"', 'af_heart', 'speed=1.0', 'narration.json']) {
    assert.ok(synthesizer.includes(phrase), phrase);
  }
});

test('supported runtime stays aligned across package metadata, CI and both READMEs', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, 'package.json'), 'utf8'));
  const lock = JSON.parse(await fs.readFile(path.join(repoRoot, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.engines.node, '>=22.18.0');
  assert.equal(lock.packages[''].engines.node, pkg.engines.node);
  for (const name of ['README.md', 'README.es.md']) {
    assert.match(await fs.readFile(path.join(repoRoot, name), 'utf8'), /Node\.js 22\.18\+/);
  }
  const workflows = await fs.readdir(path.join(repoRoot, '.github/workflows'));
  for (const name of workflows.filter((file) => file.endsWith('.yml'))) {
    const content = await fs.readFile(path.join(repoRoot, '.github/workflows', name), 'utf8');
    assert.doesNotMatch(content, /node-version:\s*['"]?20\b|node:\s*\[[^\]]*['"]20['"]/, name);
  }
  const ci = await fs.readFile(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /node: \['22', '24'\]/);
  assert.match(ci, /node-version: '24'/);
});

test('modernization docs distinguish guardrails and evidence from host certification', async () => {
  const compatibility = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/agent-compatibility.md'), 'utf8');
  assert.match(compatibility, /review and trust/);
  assert.match(compatibility, /does not deny other tools/);
  assert.doesNotMatch(compatibility, /Codex.*do not currently support project-level settings hooks/);
  for (const [name, link] of [
    ['README.md', 'modernization.md'],
    ['README.es.md', 'modernization.es.md']
  ]) {
    assert.ok((await fs.readFile(path.join(repoRoot, name), 'utf8')).includes(link));
  }
  const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/modernization.md'), 'utf8');
  assert.match(guide, /execute --record-evidence/);
  assert.match(guide, /not signed/);
  assert.match(guide, /remain pending/);
});

test('SARIF docs describe validation outcomes separately from execution and external uploads', async () => {
  for (const name of ['modernization.md', 'modernization.es.md']) {
    const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8');
    assert.match(guide, /validate-target --sarif/);
    assert.match(guide, /\]\(sarif\.md\)/);
  }
  const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/sarif.md'), 'utf8');
  for (const required of ['2.1.0', 'mutually exclusive', 'Exit code `0`', 'executionSuccessful', 'does not', 'UTF-8']) {
    assert.ok(guide.includes(required), required);
  }
  assert.match(guide, /No live GitHub upload/);
});

test('PR summary docs preserve committed-only scope, exact links and pending verification', async () => {
  for (const name of ['modernization.md', 'modernization.es.md']) {
    const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8');
    assert.match(guide, /pr-summary --base origin\/main/);
    assert.match(guide, /\]\(pr-impact-summary\.md\)/);
  }
  const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/pr-impact-summary.md'), 'utf8');
  for (const phrase of [
    'merge-base',
    'exact, case-sensitive',
    'not an exhaustive test selection',
    'excluded',
    '--force',
    'not assessed',
    'not registered'
  ]) {
    assert.ok(guide.includes(phrase), phrase);
  }
});

test('modular installation docs keep core validators and distinguish payload selection from package splitting', async () => {
  const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/modular-installation.md'), 'utf8');
  for (const phrase of [
    'full framework',
    'single complete package',
    'All validators',
    'automation-presets',
    'union',
    '--force',
    'install-modules.json',
    'non-pruning'
  ]) {
    assert.ok(guide.includes(phrase), phrase);
  }
  for (const name of ['modernization.md', 'modernization.es.md', 'cli-reference.md']) {
    assert.match(await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8'), /\]\(modular-installation\.md\)/);
  }
});

test('runtime and OpenCode V2 docs preserve fail-closed behavior and experimental boundaries', async () => {
  const modular = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/modular-installation.md'), 'utf8');
  for (const phrase of [
    'runtime-automation',
    'runtime-reporting',
    'runtime-observability',
    'runtime-development',
    'Version 1',
    'version 2',
    'never silently skipped'
  ]) {
    assert.ok(modular.includes(phrase), phrase);
  }
  const plugin = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/opencode-v2-plugin.md'), 'utf8');
  for (const phrase of [
    '--opencode-plugin',
    '2.2.4',
    'experimental.idle',
    'already happened',
    'one',
    'not real-host E2E certification'
  ]) {
    assert.ok(plugin.includes(phrase), phrase);
  }
  for (const name of ['modernization.md', 'modernization.es.md', 'agent-compatibility.md', 'cli-reference.md']) {
    assert.match(await fs.readFile(path.join(repoRoot, 'docs/qa-ai', name), 'utf8'), /\]\(opencode-v2-plugin\.md\)/);
  }
});

test('security hardening docs distinguish bounded checks from sandboxing', async () => {
  const extensions = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/extensibility.md'), 'utf8');
  for (const phrase of ['30-second timeout', '1 MiB', 'not a sandbox']) assert.ok(extensions.includes(phrase), phrase);
  const plugin = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/opencode-v2-plugin.md'), 'utf8');
  for (const phrase of ['invalidates pending idle feedback', 'serialized per plugin instance', 'not raw server errors'])
    assert.ok(plugin.includes(phrase), phrase);
});

test('OpenCode adapter docs describe default validation separately from the opt-in V2 plugin', async () => {
  const template = await fs.readFile(path.join(repoRoot, '.qa-ai/adapters/opencode/README.md'), 'utf8');
  assert.equal(await fs.readFile(path.join(repoRoot, '.opencode/README.md'), 'utf8'), template);
  for (const phrase of [
    '.qa-ai/qa-ai.config.yaml',
    '--opencode-plugin',
    'experimental.idle',
    'default adapter',
    'not a sandbox',
    'not real-host E2E certification'
  ]) {
    assert.ok(template.includes(phrase), phrase);
  }
  assert.doesNotMatch(
    template,
    /Self-Validation \(Hookless Host\)|OpenCode does not support automatic settings-level hooks/
  );
});

test('configuration and CLI references expose the provenance contract and real command flags', async () => {
  const schema = JSON.parse(await fs.readFile(path.join(repoRoot, '.qa-ai/contracts/config.v1.schema.json'), 'utf8'));
  const configGuide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/config-schema.md'), 'utf8');
  assert.match(configGuide, /### `execution\.provenance`/);
  const provenance = schema.properties.execution.properties.provenance;
  for (const key of Object.keys(provenance.properties)) assert.ok(configGuide.includes(`| \`${key}\``), key);
  for (const mode of provenance.properties.mode.enum) assert.ok(configGuide.includes(`\`${mode}\``), mode);
  for (const phrase of ['off` (default)', 'maxAgeHours', '0.01', 'not signed', '--allow-missing'])
    assert.ok(configGuide.includes(phrase), phrase);

  const cli = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/cli-reference.md'), 'utf8');
  for (const [script, flags] of [
    ['execute.mjs', ['--record-evidence', '--force', '--dry-run', '--id', '--plan']],
    ['validate-target.mjs', ['--sarif', '--json']],
    ['validate-execution-evidence.mjs', ['--allow-missing', '--json']]
  ]) {
    const help = execFileSync(process.execPath, [path.join(repoRoot, '.qa-ai/scripts', script), '--help'], {
      encoding: 'utf8',
      timeout: 10000
    });
    for (const flag of flags) {
      assert.ok(help.includes(flag), `${script}: ${flag}`);
      assert.ok(cli.includes(flag), `CLI reference: ${flag}`);
    }
  }
  for (const phrase of ['mutually exclusive', 'not proof that tests ran', 'does not write a file'])
    assert.ok(cli.includes(phrase), phrase);
});

test('threat model includes optional Codex/OpenCode controls without claiming sandboxing or certification', async () => {
  const model = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/threat-model.md'), 'utf8');
  for (const phrase of [
    '--adapters codex --hooks',
    '--opencode-plugin',
    'experimental.idle',
    'not a sandbox',
    'real-host',
    'not a signed attestation'
  ])
    assert.ok(model.includes(phrase), phrase);
  assert.match(model, /\]\(opencode-v2-plugin\.md\)/);
  assert.match(model, /\]\(sarif\.md\)/);
});

test('stale prerelease versions fail in evergreen docs but historical files stay outside the check', () => {
  const errors = findStaleEvergreenVersions(
    new Map([
      ['README.md', 'Current version: 0.5.0-beta.0'],
      ['README.es.md', 'Canal actual: beta']
    ])
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /README\.md:1/);
});

test('lifecycle claims require Release Candidate in both READMEs and SECURITY', () => {
  const errors = validateLifecycleClaims(
    new Map([
      ['README.md', 'QA FlowKit is in **Release Candidate**'],
      ['README.es.md', 'QA FlowKit está en fase de **candidato a versión estable (RC)**'],
      ['SECURITY.md', 'The project is currently in Release Candidate (RC).']
    ])
  );
  assert.deepEqual(errors, []);
});

test('audit documentation must match the CI threshold', () => {
  const errors = validateAuditDocumentation(
    'run: npm audit --audit-level=low',
    'Pull requests run `npm audit --audit-level=high`.'
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /does not match CI/);
});

test('canonical validation commands are required in maintainer docs', () => {
  const commands = [
    'npm ci',
    'npm run lint',
    'npm run format:check',
    'npm run docs:check',
    'npm run validate:oss-extraction',
    'node .github/scripts/verify-npm-pack.mjs'
  ].join('\n');
  const errors = validateRequiredCommands(
    new Map([
      ['AGENTS.md', commands],
      ['docs/qa-ai/release-checklist.md', commands.replace('npm run docs:check', '')]
    ]),
    {
      scripts: {
        'docs:build': 'node build.mjs',
        'docs:check': 'node check.mjs',
        'test:doc-consistency': 'node --test test.mjs',
        'validate:oss-extraction': 'node check.mjs'
      }
    }
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /release-checklist\.md.*npm run docs:check/);
});

test('broken local Markdown links fail while external and existing links pass', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-flowkit-doc-check-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));

  await fs.mkdir(path.join(root, 'docs'));
  await fs.writeFile(path.join(root, 'existing.md'), '# Existing\n');
  await fs.writeFile(
    path.join(root, 'docs', 'guide.md'),
    '[existing](../existing.md)\n[external](https://example.com)\n[missing](missing.md)\n'
  );

  const errors = await findBrokenLocalMarkdownLinks(root, ['docs/guide.md']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /missing\.md/);
});

test('agent guidance contributor and architecture documentation stays aligned', async () => {
  const customization = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/customizing-agents.md'), 'utf8');
  const architecture = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/architecture.md'), 'utf8');
  const routing = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/specialist-routing-matrix.md'), 'utf8');
  const rules = await fs.readFile(path.join(repoRoot, '.qa-ai/rules/README.md'), 'utf8');

  assert.match(customization, /agent-guidance\.v1\.json/);
  assert.match(customization, /Never edit `specialists\/active\.md` manually/);
  assert.match(customization, /test:agent-guidance/);
  assert.match(architecture, /does not control workflow order/);
  assert.match(routing, /all 42 specialist IDs/);
  assert.match(rules, /validate-agent-guidance\.mjs/);
});

test('phase-scoped permissions are documented in customizing-agents', async () => {
  const customization = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/customizing-agents.md'), 'utf8');
  assert.match(customization, /phasePermissions/);
  assert.match(customization, /Phase-scoped permissions/);
  assert.match(customization, /approvalGates/);
  assert.match(customization, /AGENT_UNSAFE_PATH/);
  assert.match(customization, /Safe auxiliary paths/);
});

test('workflow vs agent-guidance contract authority is documented in architecture', async () => {
  const architecture = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/architecture.md'), 'utf8');
  assert.match(architecture, /Workflow contract vs agent-guidance contract/);
  assert.match(architecture, /workflow\.v1\.json.*authoritative/s);
  assert.match(architecture, /agent-guidance\.v1\.json.*records stable\s+metadata/s);
});

test('agent-guidance contract is noted as experimental with V3 semantics in public-contracts', async () => {
  const contracts = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/public-contracts.md'), 'utf8');
  assert.match(contracts, /Subject to V3 semantics/);
  assert.match(contracts, /agent-guidance\.v1\.json.*experimental/);
});

test('routing precedence, explicit selection and cache semantics are documented', async () => {
  const routing = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/specialist-routing-matrix.md'), 'utf8');
  assert.match(routing, /Routing precedence/);
  assert.match(routing, /Explicit specialist selection/);
  assert.match(routing, /Cache semantics/);
  assert.match(routing, /Explicit user instruction/);
  assert.match(routing, /Never edit `active\.md` manually/);
});

test('new agent-guidance error codes are documented in troubleshooting', async () => {
  const troubleshooting = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/troubleshooting.md'), 'utf8');
  const requiredCodes = [
    'AGENT_PERMISSION_PHASE_MISMATCH',
    'AGENT_EXTERNAL_WRITE_UNGOVERNED',
    'AGENT_APPROVAL_GATE_PHASE_MISMATCH',
    'AGENT_UNKNOWN_APPROVAL_GATE',
    'AGENT_UNSAFE_PATH',
    'AGENT_READONLY_MUTATION',
    'AGENT_CONTRACT_MISSING',
    'AGENT_CONTRACT_PARSE',
    'AGENT_SCHEMA_MISSING',
    'AGENT_SCHEMA_PARSE',
    'AGENT_WORKFLOW_MISSING',
    'AGENT_WORKFLOW_PARSE',
    'AGENT_CONFIG_SCHEMA_MISSING',
    'AGENT_CONFIG_SCHEMA_PARSE'
  ];
  for (const code of requiredCodes) {
    assert.match(troubleshooting, new RegExp(code), `Missing error code: ${code}`);
  }
});

test('npm-pack-allowlist includes agent-guidance contract and schema files', async () => {
  const allowlist = await fs.readFile(
    path.join(repoRoot, '.qa-ai', 'scripts', 'lib', 'npm-pack-allowlist.mjs'),
    'utf8'
  );
  assert.match(allowlist, /agent-guidance\.v1\.json/);
  assert.match(allowlist, /agent-guidance\.v1\.schema\.json/);
  assert.match(allowlist, /agent-guidance-contract\.mjs/);
});

test('governed sync documents distinct snapshot files and evidence limitations', async () => {
  const guide = await fs.readFile(path.join(repoRoot, 'docs/qa-ai/governed-sync.md'), 'utf8');
  assert.match(guide, /distinct pre-apply and post-apply snapshot files/);
  assert.match(guide, /must not be reused as post-apply evidence/);
  assert.match(guide, /for an applied update the case hash must change/);
  assert.match(guide, /whether a fresh remote read actually occurred/);
});
