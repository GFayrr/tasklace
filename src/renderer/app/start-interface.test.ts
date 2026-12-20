import { flushSync } from 'svelte';
import { requireThemeFileName } from '../../core/theme/theme-file';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAppContext, settle } from './testing/fake-app-context';
import { listenForUnexpectedErrors, startInterface } from './start-interface';
import type { AppState } from './app-state.svelte';

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
});

/** Adds the application root the page is served with. */
function addRoot(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  return root;
}

/** Starts the interface with a fake bridge whose close requests are kept, returning the state it started. */
async function started(
  prepare: (fake: ReturnType<typeof fakeAppContext>) => void = () => undefined,
) {
  const fake = fakeAppContext();
  prepare(fake);
  const captured: {
    app: AppState | null;
    flush: (() => Promise<boolean>) | null;
    outside: (() => void) | null;
  } = {
    app: null,
    flush: null,
    outside: null,
  };
  const context = {
    ...fake.context,
    bridge: {
      ...fake.context.bridge,
      onFlushRequested: (next: () => Promise<boolean>) => {
        captured.flush = next;
      },
      onOutsideRequest: (listener: () => void) => {
        captured.outside = listener;
      },
    },
  };
  const root = addRoot();
  const calls: string[] = [];
  await startInterface(document, context, (running) => {
    calls.push(...fake.control.calls);
    captured.app = running;
  });
  const { app, flush, outside } = captured;
  if (app === null || flush === null || outside === null) {
    throw new Error('The interface did not start.');
  }
  return { app, flush, outside, root, calls, ...fake };
}

describe('startInterface', () => {
  it('refuses a page without the application root', async () => {
    await expect(
      startInterface(document, fakeAppContext().context, () => undefined),
    ).rejects.toThrow('The page has no application root.');
  });

  it('applies the theme, shows the interface, tells the caller before loading the recent projects, and marks the root started', async () => {
    const { root, calls, control } = await started();
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#F7F6F3');
    expect(root.dataset['started']).toBe('true');
    expect(root.querySelectorAll('.welcome')).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(control.calls).toEqual(['recentProjects']);
  });

  it('reads the theme chosen on this computer before showing the interface, and shows the next one chosen', async () => {
    const { app } = await started((fake) => {
      const { appearance } = fake.control;
      appearance.shown = {
        ...appearance.shown,
        choice: { kind: 'official', theme: 'graphite' },
      };
    });
    const style = document.documentElement.style;
    expect([style.getPropertyValue('--color-background'), style.colorScheme]).toEqual([
      '#1B1A18',
      'dark',
    ]);
    await app.appearance.choose({ kind: 'official', theme: 'sand-graphite' });
    flushSync();
    expect([style.getPropertyValue('--color-background'), style.colorScheme]).toEqual([
      '#F7F6F3',
      'light',
    ]);
  });

  it('tells the user, until they dismiss it, that the file of the theme chosen is gone', async () => {
    const { app } = await started(({ control: { appearance } }) => {
      appearance.shown = {
        ...appearance.shown,
        lostTheme: {
          file: requireThemeFileName('harbour.tasklace-theme'),
          isChoiceKept: false,
        },
      };
    });
    expect(app.notices.map(({ kind, text, lasting }) => [kind, text, lasting])).toEqual([
      [
        'warning',
        'The file “harbour.tasklace-theme” of your theme is gone, so Tasklace shows Sand & Graphite again.',
        true,
      ],
    ]);
  });

  it('tells the user that the theme chosen could not be read, and starts all the same', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { app } = await started(({ control: { appearance } }) => {
      appearance.failure = { code: 'READ_FAILED' };
    });
    expect(app.notices.map(({ kind, text, lasting }) => [kind, text, lasting])).toEqual([
      ['warning', 'The theme chosen on this computer could not be read for now.', true],
    ]);
  });

  it('shows nothing until the theme chosen on this computer is known, so that the page never shows another first', async () => {
    const fake = fakeAppContext();
    const answer =
      Promise.withResolvers<Awaited<ReturnType<typeof fake.context.bridge.appearance>>>();
    const context = {
      ...fake.context,
      bridge: { ...fake.context.bridge, appearance: () => answer.promise },
    };
    const root = addRoot();
    const starting = startInterface(document, context, () => undefined);
    await settle();
    expect([root.dataset['started'], root.childElementCount]).toEqual([undefined, 0]);
    answer.resolve({
      ok: true,
      value: {
        ...fake.control.appearance.shown,
        choice: { kind: 'official', theme: 'graphite' },
      },
    });
    await starting;
    expect(root.dataset['started']).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#1B1A18');
  });

  it('answers a request to close by preparing the close, and keeps the window open after an unexpected error, reporting it', async () => {
    const { app, flush } = await started();
    expect(await flush()).toBe(true);
    const fault = new Error('broken on purpose');
    vi.spyOn(app, 'prepareClose').mockRejectedValueOnce(fault);
    const reported = vi.spyOn(app, 'reportUnexpectedError').mockImplementation(() => undefined);
    expect(await flush()).toBe(false);
    expect(reported).toHaveBeenCalledWith(fault);
  });
});

describe('what arrives from outside', () => {
  it('is taken each time the main process tells of it, an unexpected error being reported', async () => {
    const { app, outside, control } = await started();
    expect(control.setup.requests).toEqual([['setupState'], ['takeOutsideRequest']]);
    outside();
    await settle();
    expect(control.setup.requests.at(-1)).toEqual(['takeOutsideRequest']);
    expect(control.setup.requests).toHaveLength(3);
    const fault = new Error('broken on purpose');
    vi.spyOn(app, 'takeOutsideRequest').mockRejectedValueOnce(fault);
    const reported = vi.spyOn(app, 'reportUnexpectedError').mockImplementation(() => undefined);
    outside();
    await settle();
    expect(reported).toHaveBeenCalledWith(fault);
  });
});

describe('listenForUnexpectedErrors', () => {
  it('reports a rejected promise nothing handled, marking it handled, and an error with its object or its place', async () => {
    const target = new EventTarget() as Pick<Window, 'addEventListener'> & EventTarget;
    const reported: unknown[] = [];
    listenForUnexpectedErrors(target, (error) => reported.push(error));
    const rejection = Object.assign(new Event('unhandledrejection', { cancelable: true }), {
      reason: 'lost',
    });
    target.dispatchEvent(rejection);
    const fault = new Error('thrown');
    target.dispatchEvent(Object.assign(new Event('error'), { error: fault }));
    target.dispatchEvent(
      Object.assign(new Event('error'), {
        error: null,
        message: 'Script error',
        filename: 'app.js',
        lineno: 3,
        colno: 7,
      }),
    );
    await settle();
    expect(rejection.defaultPrevented).toBe(true);
    expect(reported).toEqual(['lost', fault, 'Script error (app.js:3:7)']);
  });
});
