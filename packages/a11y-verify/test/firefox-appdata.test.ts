import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Browser } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate } from '../src/substrate/playwright.js';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, mkdirSync: vi.fn(actual.mkdirSync), mkdtempSync: vi.fn(actual.mkdtempSync), rmSync: vi.fn(actual.rmSync) };
});

const URL = 'https://example.test/component';
const spec = withSpecId({
  specVersion: 1,
  ticket: { key: 'FIREFOX-APPDATA', url: URL, title: 'Firefox app data', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: { kind: 'component', harnessUrl: URL, component: 'Probe', fixture: 'default' },
  target: { selector: 'body' },
  assertions: [],
  scope: { allowedWritePaths: [], maxFilesChanged: 0, maxLinesChanged: 0 },
});

function fakeBrowser() {
  const page = {
    setDefaultTimeout: vi.fn(),
    goto: vi.fn().mockResolvedValue(null),
    url: vi.fn().mockReturnValue(URL),
    mouse: { move: vi.fn().mockResolvedValue(undefined) },
  };
  const context = { newPage: vi.fn().mockResolvedValue(page), close: vi.fn().mockResolvedValue(undefined) };
  const browser = {
    newContext: vi.fn().mockResolvedValue(context),
    close: vi.fn().mockResolvedValue(undefined),
    isConnected: vi.fn().mockReturnValue(true),
  };
  return Object.assign(browser, { page, context });
}

afterEach(() => vi.restoreAllMocks());

describe('Firefox managed app data', () => {
  it('uses private data roots and removes them after closing the browser', async () => {
    const browser = fakeBrowser();
    const launch = vi.spyOn(firefox, 'launch').mockResolvedValue(browser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    const session = await substrate.open(spec, { engine: 'firefox' });
    const options = launch.mock.calls[0]![0]!;
    const appData = options.env?.MOZ_APP_DATA;
    const localAppData = options.env?.MOZ_LOCAL_APP_DATA;
    expect(appData).toBeTruthy();
    expect(localAppData).toBeTruthy();
    expect(appData).not.toBe(localAppData);
    expect(options.env?.PATH).toBe(process.env.PATH);
    expect(existsSync(appData!)).toBe(true);
    expect(existsSync(localAppData!)).toBe(true);
    expect(session.engine).toBe('firefox');
    await session.close();
    await substrate.dispose();
    expect(browser.close).toHaveBeenCalledOnce();
    expect(existsSync(dirname(appData!))).toBe(false);
  });

  it('shares a pending launch across simultaneous Firefox opens', async () => {
    const browser = fakeBrowser();
    let resolveLaunch!: (browser: Browser) => void;
    const launch = vi.spyOn(firefox, 'launch').mockImplementation(() => new Promise(resolve => { resolveLaunch = resolve; }));
    const substrate = new PlaywrightSubstrate();
    const first = substrate.open(spec, { engine: 'firefox' });
    const second = substrate.open(spec, { engine: 'firefox' });
    expect(launch).toHaveBeenCalledOnce();
    resolveLaunch(browser as unknown as Browser);
    const sessions = await Promise.all([first, second]);
    expect(browser.newContext).toHaveBeenCalledTimes(2);
    await Promise.all(sessions.map(session => session.close()));
    await substrate.dispose();
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it('removes the owned root after launch failure and allows retry', async () => {
    const browser = fakeBrowser();
    const launch = vi.spyOn(firefox, 'launch')
      .mockRejectedValueOnce(new Error('launch failed'))
      .mockResolvedValueOnce(browser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    await expect(substrate.open(spec, { engine: 'firefox' })).rejects.toThrow('launch failed');
    const failedRoot = dirname(launch.mock.calls[0]![0]!.env!.MOZ_APP_DATA!);
    expect(existsSync(failedRoot)).toBe(false);
    const session = await substrate.open(spec, { engine: 'firefox' });
    expect(launch).toHaveBeenCalledTimes(2);
    await session.close();
    await substrate.dispose();
  });

  it('retains a connected browser and its root when close fails, then retries disposal', async () => {
    const browser = fakeBrowser();
    browser.close.mockRejectedValueOnce(new Error('close failed'));
    const launch = vi.spyOn(firefox, 'launch').mockResolvedValue(browser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    const session = await substrate.open(spec, { engine: 'firefox' });
    const root = dirname(launch.mock.calls[0]![0]!.env!.MOZ_APP_DATA!);
    await session.close();
    await expect(substrate.dispose()).rejects.toThrow('Failed to dispose browsers');
    expect(existsSync(root)).toBe(true);
    await substrate.dispose();
    expect(browser.close).toHaveBeenCalledTimes(2);
    expect(existsSync(root)).toBe(false);
  });

  it('reports a disconnected close failure after removing its root', async () => {
    const browser = fakeBrowser();
    browser.close.mockRejectedValueOnce(new Error('close failed'));
    browser.isConnected.mockReturnValue(false);
    const launch = vi.spyOn(firefox, 'launch').mockResolvedValue(browser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    const session = await substrate.open(spec, { engine: 'firefox' });
    const root = dirname(launch.mock.calls[0]![0]!.env!.MOZ_APP_DATA!);
    await session.close();
    await expect(substrate.dispose()).rejects.toThrow('Failed to dispose browsers');
    expect(existsSync(root)).toBe(false);
  });

  it('preserves launch and cleanup failures together', async () => {
    const launch = vi.spyOn(firefox, 'launch').mockRejectedValueOnce(new Error('launch failed'));
    vi.mocked(rmSync).mockImplementationOnce(() => { throw new Error('cleanup failed'); });
    const substrate = new PlaywrightSubstrate();
    const error = await substrate.open(spec, { engine: 'firefox' }).catch(error => error);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map(e => e.message)).toEqual(['launch failed', 'cleanup failed']);
    rmSync(dirname(launch.mock.calls[0]![0]!.env!.MOZ_APP_DATA!), { recursive: true, force: true });
  });

  it('preserves directory creation and cleanup failures together', async () => {
    vi.mocked(mkdirSync).mockImplementationOnce(() => { throw new Error('mkdir failed'); });
    vi.mocked(rmSync).mockImplementationOnce(() => { throw new Error('cleanup failed'); });
    const substrate = new PlaywrightSubstrate();
    const error = await substrate.open(spec, { engine: 'firefox' }).catch(error => error);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map(e => e.message)).toEqual(['mkdir failed', 'cleanup failed']);
    rmSync(vi.mocked(mkdtempSync).mock.results.at(-1)!.value as string, { recursive: true, force: true });
  });

  it('rejects opens while disposal waits for a pending launch', async () => {
    const browser = fakeBrowser();
    let resolveLaunch!: (browser: Browser) => void;
    vi.spyOn(firefox, 'launch').mockImplementation(() => new Promise(resolve => { resolveLaunch = resolve; }));
    const substrate = new PlaywrightSubstrate();
    const opening = substrate.open(spec, { engine: 'firefox' });
    const disposing = substrate.dispose();
    await expect(substrate.open(spec, { engine: 'firefox' })).rejects.toThrow('disposing');
    resolveLaunch(browser as unknown as Browser);
    await expect(opening).rejects.toThrow('disposing');
    await disposing;
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it('rejects an open that resumes after disposal has already completed', async () => {
    const browser = fakeBrowser();
    let releaseNavigation!: () => void;
    let startedNavigation!: () => void;
    const navigating = new Promise<void>(resolve => { startedNavigation = resolve; });
    browser.page.goto.mockImplementation(() => {
      startedNavigation();
      return new Promise(resolve => { releaseNavigation = () => resolve(null); });
    });
    vi.spyOn(firefox, 'launch').mockResolvedValue(browser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    const opening = substrate.open(spec, { engine: 'firefox' });
    await navigating;
    await substrate.dispose();
    releaseNavigation();
    await expect(opening).rejects.toThrow('was disposed during open');
  });

  it('keeps Chromium and WebKit launch options unchanged', async () => {
    const chromiumBrowser = fakeBrowser();
    const webkitBrowser = fakeBrowser();
    const chromiumLaunch = vi.spyOn(chromium, 'launch').mockResolvedValue(chromiumBrowser as unknown as Browser);
    const webkitLaunch = vi.spyOn(webkit, 'launch').mockResolvedValue(webkitBrowser as unknown as Browser);
    const substrate = new PlaywrightSubstrate();
    const first = await substrate.open(spec, { engine: 'chromium' });
    const second = await substrate.open(spec, { engine: 'webkit' });
    expect(chromiumLaunch).toHaveBeenCalledWith({ headless: true });
    expect(webkitLaunch).toHaveBeenCalledWith({ headless: true });
    await first.close();
    await second.close();
    await substrate.dispose();
  });
});
