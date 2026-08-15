/** A fully-populated, valid `ComponentDossier` (as plain, JSON-round-trippable data) for tests to mutate from. */
export function validDossierInput(): Record<string, unknown> {
  return {
    componentPath: 'src/components/Tooltip.tsx',
    derivedAtSha: 'a'.repeat(40),
    repoRoot: 'sv-mosaic',
    propChain: {
      status: 'known',
      value: [
        { component: 'Tooltip', file: 'src/components/Tooltip.tsx', props: ['onClose', 'anchorEl'] },
        { component: 'IconButton', file: 'src/components/IconButton.tsx', props: ['onClose'] },
      ],
    },
    consumers: { status: 'known', value: ['src/pages/Ribbon.tsx', 'src/pages/Toolbar.tsx'] },
    harnessAddress: { status: 'known', value: { kind: 'storybook', storyId: 'components-tooltip--default' } },
    knownQuirks: { status: 'known', value: ['MUI forwards onClose to the backdrop click too'] },
  };
}
