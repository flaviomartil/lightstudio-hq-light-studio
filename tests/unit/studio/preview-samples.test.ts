import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createBlockPageView,
  createBlockSourceSnapshot,
  resolvePageBlocks,
} from '../../../packages/compose/src/index.js';
import {
  AssetSchema,
  CollectionSchema,
  PageV2Schema,
  ProjectV2Schema,
  WorkSchema,
  type BlockResourceView,
} from '../../../packages/core-schema/src/index.js';
import { sha256Hex } from '../../../packages/media/src/index.js';
import {
  renderBlockPage,
  type BlockRenderBundle,
} from '../../../packages/site-runtime/src/index.js';
import {
  createNodeResourceSource,
  loadRuntimeVendors,
} from '../../../packages/skill-cli/src/index.js';
import {
  blockResourceView,
  loadBlock,
  loadStyleFamily,
} from '../../../packages/templates/src/index.js';
import { describe, expect, it } from 'vitest';

import {
  PREVIEW_LOCALES,
  assembleBlockPreviewSample,
  findPreviewMediaByPath,
  findPreviewMediaBySha12,
  loadPreviewSamplePack,
  previewTargetFromManifest,
} from '../../../apps/studio/src/server/preview-samples/index.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const STYLE_FAMILIES_ROOT = join(REPO_ROOT, 'apps', 'site-runtime', 'style-families');

describe('apps/studio/src/server/preview-samples', () => {
  it('ships 6-8 local WebP sample photos totaling <= 600 KB covering all key aspects', () => {
    const pack = loadPreviewSamplePack();
    expect(pack.media.length).toBeGreaterThanOrEqual(6);
    expect(pack.media.length).toBeLessThanOrEqual(8);
    expect(pack.totalBytes).toBeLessThanOrEqual(600 * 1024);

    const aspects = new Set(pack.media.map((item) => item.aspect));
    expect(aspects.has('landscape')).toBe(true);
    expect(aspects.has('portrait')).toBe(true);
    expect(aspects.has('wide')).toBe(true);
    expect(aspects.has('square')).toBe(true);
    expect(aspects.has('compare')).toBe(true);

    const comparePair = pack.media.filter((item) => item.aspect === 'compare');
    expect(comparePair).toHaveLength(2);
    expect(comparePair[0]!.width).toBe(comparePair[1]!.width);
    expect(comparePair[0]!.height).toBe(comparePair[1]!.height);

    for (const file of pack.media) {
      expect(file.mime).toBe('image/webp');
      expect(file.bytes.byteLength).toBeGreaterThan(1024);
      // WebP RIFF header check
      expect(Buffer.from(file.bytes.subarray(0, 4)).toString('ascii')).toBe('RIFF');
      expect(Buffer.from(file.bytes.subarray(8, 12)).toString('ascii')).toBe('WEBP');
      expect(findPreviewMediaByPath(file.path)).toBe(file);
      expect(findPreviewMediaBySha12(file.sha256.slice(0, 12))).toBe(file);
    }

    for (const asset of pack.assets) {
      expect(AssetSchema.safeParse(asset).success).toBe(true);
      expect(asset.exif?.readOk).toBe(true);
      expect(asset.exif?.capturedAt).toBeTruthy();
    }
    for (const work of pack.works) {
      expect(WorkSchema.safeParse(work).success).toBe(true);
    }
    for (const collection of pack.collections) {
      expect(CollectionSchema.safeParse(collection).success).toBe(true);
    }
  });

  it('supports all 4 locales, dark/light tones, collection inputs, paired compare, and project custom blocks with zero external URLs', () => {
    const customResource: BlockResourceView = {
      origin: 'project',
      blockId: 'custom-pair-demo',
      blockVersion: '1.0.0',
      variantId: 'default',
      styleFamilyId: 'project',
      familyVersion: '1.0.0',
      digest: 'a'.repeat(64),
      adapterVersion: 'project-custom',
      admission: 'production-approved',
      pageKinds: ['home', 'custom'],
      inputs: [
        { name: 'heading', type: 'text', required: true, role: 'content', localizable: true },
        {
          name: 'body',
          type: 'text',
          required: false,
          role: 'content',
          localizable: true,
          richText: true,
        },
        {
          name: 'collection',
          type: 'collection',
          required: true,
          role: 'content',
          localizable: false,
          expand: 'cover',
        },
        {
          name: 'pair',
          type: 'works',
          required: true,
          role: 'content',
          localizable: false,
          expand: 'cover',
        },
        { name: 'portrait', type: 'assets', required: true, role: 'content', localizable: false },
        { name: 'actions', type: 'links', required: false, role: 'content', localizable: true },
      ],
      contentRequirements: {
        collection: { minItems: 3, preferredItems: 4, maxItems: 6, requiresExifDate: true },
        pair: { minItems: 2, preferredItems: 2, maxItems: 2, requiresPairedCompare: true },
        portrait: { minItems: 1, preferredItems: 1, maxItems: 1, preferredAspect: 'portrait' },
        actions: { maxItems: 2 },
      },
      files: [],
      resolveParams: () => ({ ok: true, value: {} }),
    };

    for (const locale of PREVIEW_LOCALES) {
      const assembled = assembleBlockPreviewSample(customResource, {
        locale,
        tone: locale === 'en' ? 'light' : 'dark',
      });
      expect(ProjectV2Schema.safeParse(assembled.snapshot.project).success).toBe(true);
      for (const page of assembled.snapshot.pages) {
        expect(PageV2Schema.safeParse(page).success).toBe(true);
      }
      expect(assembled.instance.source).toBe('project');
      expect(assembled.snapshot.project.site.theme?.palette).toBe(
        locale === 'en' ? 'paper' : 'darkroom',
      );
      expect(JSON.stringify(assembled.snapshot.project)).not.toMatch(/https?:\/\//i);
      expect(JSON.stringify(assembled.page)).not.toMatch(/https?:\/\//i);

      const snapshot = createBlockSourceSnapshot(assembled.snapshot);
      const resolved = resolvePageBlocks(assembled.page, snapshot, {
        locale: assembled.locale,
        purpose: 'review',
        sha256Hex,
      });
      expect(resolved.contentReady).toBe(true);
      expect(resolved.diagnostics).toEqual([]);
      expect(resolved.blocks[0]?.state).toBe('ready');
      expect(resolved.blocks[0]?.inputs['collection']?.status).toBe('ready');
      expect(resolved.blocks[0]?.inputs['collection']?.count).toBe(4);
      expect(resolved.blocks[0]?.inputs['pair']?.status).toBe('ready');
      expect(resolved.blocks[0]?.inputs['pair']?.count).toBe(2);
      expect(resolved.blocks[0]?.inputs['portrait']?.status).toBe('ready');
      expect(resolved.blocks[0]?.inputs['actions']?.status).toBe('ready');
    }
  });

  it('resolves and renders ALL 616 variants (597 default + 19 non-default) across swiss-editorial (270) and soft-minimal (327) with 4 locales and dark/light tones', async () => {
    const families = [
      { id: 'swiss-editorial', expectedCount: 270 },
      { id: 'soft-minimal', expectedCount: 327 },
    ] as const;

    const runtimeVendors = await loadRuntimeVendors([
      join(REPO_ROOT, 'apps', 'site-runtime', 'runtime-vendors'),
    ]);
    let totalBlocks = 0;
    let totalVariantBundles = 0;
    let nonDefaultVariants = 0;
    const failures: string[] = [];

    for (const fam of families) {
      const familyRoot = join(STYLE_FAMILIES_ROOT, fam.id);
      const source = createNodeResourceSource(familyRoot);
      const familyResult = await loadStyleFamily(source);
      expect(familyResult.ok).toBe(true);
      if (!familyResult.ok) continue;

      const family = familyResult.value;
      expect(family.blocks).toHaveLength(fam.expectedCount);

      for (const entry of family.blocks) {
        totalBlocks += 1;
        const baseLoaded = await loadBlock(source, {
          blockId: entry.id,
          version: entry.version,
          variantId: 'default',
        });
        if (!baseLoaded.ok) {
          failures.push(`${fam.id}/${entry.id}@default: loadBlock failed`);
          continue;
        }

        const variants = baseLoaded.value.manifest.variants;
        for (const variant of variants) {
          totalVariantBundles += 1;
          if (variant.id !== 'default') {
            nonDefaultVariants += 1;
          }
          const tag = `${fam.id}/${entry.id}@${variant.id}`;
          const loaded =
            variant.id === baseLoaded.value.variant.id
              ? baseLoaded
              : await loadBlock(source, {
                  blockId: entry.id,
                  version: entry.version,
                  variantId: variant.id,
                });
          if (!loaded.ok) {
            failures.push(`${tag}: loadBlock failed`);
            continue;
          }

          const bundle = loaded.value;
          const requiredParams = (
            bundle.variant.paramsSchema as { readonly required?: readonly string[] } | undefined
          )?.required;
          if (requiredParams !== undefined && requiredParams.length > 0) {
            failures.push(
              `${tag}: paramsSchema declares required=${JSON.stringify(requiredParams)}`,
            );
          }

          const resource = blockResourceView(bundle, {
            admission: 'production-approved',
            familyDigest: family.digest,
            adapterVersion: bundle.manifest.provenance.adapted?.adapterVersion ?? 'native',
          });
          if (!resource.resolveParams({}).ok) {
            failures.push(`${tag}: resolveParams({}) failed`);
          }

          // Verify previewTargetFromManifest stays consistent with BlockResourceView and variantId
          const targetFromManifest = previewTargetFromManifest(
            bundle.manifest,
            bundle.variant.id,
            family.digest,
          );
          expect(targetFromManifest.blockId).toBe(resource.blockId);
          expect(targetFromManifest.variantId).toBe(variant.id);

          const locale = PREVIEW_LOCALES[(totalVariantBundles - 1) % PREVIEW_LOCALES.length]!;
          const tone = totalVariantBundles % 2 === 0 ? 'light' : 'dark';
          const assembled = assembleBlockPreviewSample(resource, { locale, tone });

          const snapshot = createBlockSourceSnapshot(assembled.snapshot);
          const resolved = resolvePageBlocks(assembled.page, snapshot, {
            locale: assembled.locale,
            ...(assembled.currentWorkId === undefined
              ? {}
              : { currentWorkId: assembled.currentWorkId }),
            purpose: 'review',
            sha256Hex,
          });

          const block = resolved.blocks[0];
          if (!resolved.contentReady || block === undefined || block.state !== 'ready') {
            failures.push(
              `${tag} (${locale}/${tone}): state=${String(block?.state)} diagnostics=${JSON.stringify(resolved.diagnostics)}`,
            );
            continue;
          }

          for (const [inputName, resolvedInput] of Object.entries(block.inputs)) {
            if (
              resolvedInput.status === 'missing' ||
              resolvedInput.status === 'empty' ||
              resolvedInput.status === 'insufficient' ||
              resolvedInput.status === 'overflow'
            ) {
              failures.push(
                `${tag} (${locale}/${tone}): input "${inputName}" status=${resolvedInput.status} count=${String(resolvedInput.count)}`,
              );
            }
          }

          const pageView = createBlockPageView(snapshot, resolved);
          const scriptFile = bundle.variant.files.script;
          const enhancement =
            bundle.script !== undefined && scriptFile !== undefined
              ? {
                  source: bundle.script,
                  sha256: scriptFile.sha256,
                  admission: 'host-reviewed' as const,
                  motion: Boolean(bundle.variant.layoutBehavior?.viewportEffects),
                }
              : undefined;
          const renderBundle: BlockRenderBundle = {
            bundle,
            resource,
            ...(enhancement === undefined ? {} : { enhancement }),
          };
          const rendered = renderBlockPage({
            page: pageView,
            bundles: [renderBundle],
            purpose: 'review',
            sha256Hex,
            runtimeVendors,
          });
          if (!rendered.ok) {
            failures.push(
              `${tag} (${locale}/${tone}): renderBlockPage failed ${JSON.stringify(rendered.diagnostics)}`,
            );
            continue;
          }
          if (rendered.value.rendered.html.includes('psb-neutral-state')) {
            failures.push(`${tag} (${locale}/${tone}): rendered degraded neutral state`);
            continue;
          }
          for (const imagePath of rendered.value.imagePaths) {
            if (!assembled.mediaFiles.has(imagePath)) {
              failures.push(
                `${tag} (${locale}/${tone}): unresolved preview image path ${imagePath}`,
              );
            }
          }
        }
      }
    }

    expect(totalBlocks).toBe(597);
    expect(totalVariantBundles).toBe(616);
    expect(nonDefaultVariants).toBe(19);
    expect(failures).toEqual([]);
  }, 180_000);
});
