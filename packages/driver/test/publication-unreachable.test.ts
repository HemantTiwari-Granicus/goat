/**
 * **NORTH-STAR §9, as a structural property rather than a promise.**
 *
 * The header of `driver.ts` claims that "`run()` also contains no path that
 * pushes or opens a PR". Until 2026-09-01 that claim was tested only
 * behaviourally — `openPullRequest` throws, and a scripted run ends in
 * `REVIEWING`. Both are true of a build in which `run()` *could* reach
 * publication and merely happened not to on the paths the tests exercised.
 *
 * This walks the class's own call graph with the TypeScript parser, from
 * `run()` outwards, and asserts the publication closure is not in the reachable
 * set. Adding a `this.#publish(...)` anywhere `run()` can get to fails here,
 * whatever the scripted ports do.
 *
 * The AST idiom is `packages/dossier/test/import-graph.ts`'s, and for its
 * reason: a regex over source text is fooled by a call inside a comment or a
 * string, and would stop proving anything the day somebody wrote one.
 *
 * ## What the call graph does NOT see, named by the refutation that found it
 *
 * The BFS matches `this.<name>` only. A call reached through a local variable,
 * a destructured method, a callback stored in a `Map`, a free function outside
 * the class, or computed access (`this[key]`) is invisible to it. None of those
 * shapes exists in `driver.ts` today — so the guard is not currently defeated —
 * but the graph alone would not catch one added tomorrow.
 *
 * So there is a second, cruder assertion below that no call shape can dodge:
 * `#publish` is referenced exactly twice in the whole file, its declaration and
 * its one call site. Any new reference, by any mechanism, fails that count. It
 * is blunt and it is not fooled.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';

const DRIVER = fileURLToPath(new URL('../src/driver.ts', import.meta.url));

/** Every `this.x(...)` / `this.#x(...)` callee name inside one node. */
function calleesIn(node: ts.Node): Set<string> {
  const out = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAccessExpression(n) && n.expression.kind === ts.SyntaxKind.ThisKeyword) {
      out.add(n.name.getText());
    }
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(node, visit);
  return out;
}

interface ClassGraph {
  /** Member name → the `this.*` members its body touches. */
  readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
  /** Member name → its source text, for the identifier assertions below. */
  readonly bodies: ReadonlyMap<string, string>;
}

function buildClassGraph(className: string): ClassGraph {
  const text = readFileSync(DRIVER, 'utf8');
  const source = ts.createSourceFile(DRIVER, text, ts.ScriptTarget.ES2022, true);
  const edges = new Map<string, Set<string>>();
  const bodies = new Map<string, string>();

  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name?.getText() === className) {
      for (const member of node.members) {
        // The constructor is deliberately excluded: it is where the port is
        // captured, and it is not reachable from `run()`.
        if (ts.isConstructorDeclaration(member)) continue;
        const name = member.name?.getText();
        if (name === undefined) continue;
        edges.set(name, calleesIn(member));
        bodies.set(name, member.getText());
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { edges, bodies };
}

function reachableFrom(graph: ClassGraph, entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const name = queue.shift() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const next of graph.edges.get(name) ?? []) {
      if (!seen.has(next)) queue.push(next);
    }
  }
  return seen;
}

const graph = buildClassGraph('TicketDriver');

describe('the parser found the class it was pointed at', () => {
  // Without this, every assertion below passes vacuously on an empty graph —
  // a rename of `TicketDriver` would silently retire the whole guard.
  it('sees TicketDriver, its run() and its publication closure', () => {
    expect(graph.edges.size).toBeGreaterThan(20);
    expect(graph.edges.has('run')).toBe(true);
    expect(graph.edges.has('#publish')).toBe(true);
    expect(graph.edges.has('openPullRequest')).toBe(true);
  });

  it('follows this-calls transitively, so a two-hop path is visible', () => {
    // `run()` does not call `#stepFix` directly; it goes through `#step`.
    const reachable = reachableFrom(graph, 'run');
    expect(reachable.has('#step')).toBe(true);
    expect(reachable.has('#stepFix')).toBe(true);
  });
});

describe('no path from run() reaches the publication port', () => {
  it('does not reach the publication closure', () => {
    expect([...reachableFrom(graph, 'run')]).not.toContain('#publish');
  });

  it('names no publication method in any member run() can reach', () => {
    const reachable = reachableFrom(graph, 'run');
    const forbidden = ['pushBranch', 'openPullRequest', 'commentOnTicket', 'publicationPort'];
    for (const member of reachable) {
      const body = graph.bodies.get(member);
      if (body === undefined) continue;
      for (const name of forbidden) {
        expect(`${member} → ${body.includes(name) ? name : 'clean'}`).toBe(`${member} → clean`);
      }
    }
  });

  it('reaches the closure from openPullRequest — otherwise this guard is vacuous', () => {
    // The other half. If `#publish` were unreachable from everywhere, the
    // assertion above would hold on a driver that cannot publish at all, and
    // would stop being a statement about `run()`.
    expect([...reachableFrom(graph, 'openPullRequest')]).toContain('#publish');
  });
});

describe('the blunt check the call graph cannot replace', () => {
  const text = readFileSync(DRIVER, 'utf8');

  it('references #publish exactly three times, and they are the three sanctioned sites', () => {
    // Deliberately a whole-file count rather than a graph walk. The graph
    // matches `this.<name>` and nothing else; this catches a reference reached
    // by any mechanism at all, including ones nobody has thought of.
    //
    // The three: the field declaration, the constructor closure that captures
    // the port, and the single call inside `openPullRequest`. A fourth is a
    // failure whatever it looks like.
    const hits = [...text.matchAll(/#publish\b/g)];
    expect(hits.length).toBe(3);
  });

  it('puts each hit where it belongs', () => {
    const graph = buildClassGraph('TicketDriver');
    // The constructor is excluded from the graph on purpose — it is where the
    // port is captured and it is not reachable from `run()`. So exactly two
    // indexed members mention `#publish`: its own declaration, and the one
    // method allowed to call it.
    const inMembers = [...graph.bodies.entries()]
      .filter(([, body]) => body.includes('#publish'))
      .map(([name]) => name)
      .sort();
    expect(inMembers).toEqual(['#publish', 'openPullRequest']);
  });
});
