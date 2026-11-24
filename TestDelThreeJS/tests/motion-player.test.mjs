import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setMaxListeners } from 'node:events';
import test from 'node:test';
import vm from 'node:vm';

// These transport tests use a DOM and clock fixture, rather than a browser or GPU.
// World-specific rendering and animation content have their own tests.
setMaxListeners(0);
const source = await fs.readFile(new URL('../wwwroot/js/motion-player.js', import.meta.url), 'utf8');
const flushAsync = () => new Promise(resolve => setImmediate(resolve));

class Events {
    listeners = new Map();
    addEventListener(type, callback, options = {}) {
        if (options.signal?.aborted) return;
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(callback);
        options.signal?.addEventListener('abort', () => this.listeners.get(type)?.delete(callback), { once: true });
    }
    async emit(type, supplied = {}) {
        const event = { preventDefault() { this.defaultPrevented = true; }, ...supplied };
        await Promise.all([...(this.listeners.get(type) || [])].map(callback => callback(event)));
        return event;
    }
}

class Element extends Events {
    dataset = {};
    attributes = {};
    style = {};
    hidden = false;
    disabled = false;
    textContent = '';
    value = '0';
    bounds = { left: 100, top: 200, width: 960, height: 540 };
    setAttribute(name, value) { this.attributes[name] = String(value); }
    removeAttribute(name) { delete this.attributes[name]; }
    getBoundingClientRect() { return this.bounds; }
}

async function host({ duration = 15, failure, delayed = false, links = duration === 30, blob = false } = {}) {
    const prefix = duration === 30 ? 'decision-intelligence' : 'claude-code';
    const chapters = duration === 30 ? [
        { id: 'intro', label: 'Introduction', start: 0, preview: 1.5 },
        { id: 'framing', label: 'Decision Framing', start: 3, preview: 5 },
        { id: 'gathering', label: 'Gathering Intelligence', start: 7, preview: 9 },
        { id: 'execution', label: 'Decision Execution', start: 11, preview: 13 },
        { id: 'communication', label: 'Decision Communication', start: 15, preview: 17 },
        { id: 'assurance', label: 'Decision Assurance', start: 19, preview: 22 },
        { id: 'complete', label: 'Complete framework', start: 25, preview: 28 }
    ] : [
        { id: 'describe', label: 'Describe', start: 0, preview: 1.8 },
        { id: 'plan', label: 'Plan', start: 3, preview: 4.8 },
        { id: 'build', label: 'Build', start: 6, preview: 8.9 },
        { id: 'ship', label: 'Ship', start: 10, preview: 11.8 },
        { id: 'reveal', label: 'Reveal', start: 12.5, preview: 14.4 }
    ];
    const suffixes = ['player', 'canvas', 'shell', 'status', 'control-status', 'play', 'replay', 'fullscreen', 'save-frame', 'scrub', 'time', 'chapter'];
    const ids = new Map(suffixes.map(suffix => [suffix, new Element()]));
    ids.get('scrub').max = String(duration);
    ids.get('chapter').textContent = chapters[0].label;
    const canvas = ids.get('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const viewport = new Element();
    canvas.parentElement = viewport;
    const chapterButtons = chapters.map(chapter => {
        const button = new Element();
        button.dataset.chapterId = chapter.id;
        return button;
    });
    const reviewButtons = chapters.map(chapter => {
        const button = new Element();
        button.dataset.reviewTime = String(chapter.preview);
        return button;
    });
    const frameLinks = links ? [new Element()] : [];
    for (const link of frameLinks) {
        Object.assign(link.dataset, { frameX: '660', frameY: '976', frameWidth: '600', frameHeight: '48' });
        link.parentElement = viewport;
        link.href = 'https://www.DecisionIntelligenceBook.ai';
    }
    ids.get('player').querySelectorAll = selector => ({
        '[data-chapter-id]': chapterButtons,
        '[data-review-time]': reviewButtons,
        '[data-frame-link]': frameLinks
    })[selector] || [];

    const document = new Events();
    document.fonts = { ready: Promise.resolve() };
    document.hidden = false;
    document.getElementById = id => id.startsWith(`${prefix}-`) ? ids.get(id.slice(prefix.length + 1)) : null;
    const downloads = [];
    document.createElement = () => {
        const link = new Element();
        link.click = () => downloads.push(link);
        return link;
    };
    const window = new Events();
    const shell = ids.get('shell');
    shell.requestFullscreen = async () => {
        if (failure === 'fullscreen') throw new Error('Fullscreen rejected');
        document.fullscreenElement = shell;
        await document.emit('fullscreenchange');
    };
    document.exitFullscreen = async () => {
        document.fullscreenElement = null;
        await document.emit('fullscreenchange');
    };
    const observers = [];
    class ResizeObserver {
        constructor(callback) { this.callback = callback; this.observed = new Set(); observers.push(this); }
        observe(value) { this.observed.add(value); }
        disconnect() { this.observed.clear(); this.disconnected = true; }
    }
    const frames = new Map();
    const timers = new Map();
    let sequence = 0;
    let now = 0;
    const worlds = [];
    let release;
    const gate = delayed ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
    const createExplainer = async () => {
        await gate;
        if (failure === 'initialize') throw new Error('No graphics device');
        const world = {
            rendered: [], disposed: false,
            renderAt(time) {
                if (failure === 'render') throw new Error('Rendering failed');
                this.rendered.push(time);
            },
            screenshot() { return blob ? { type: 'image/png' } : 'data:image/png;base64,c3RpbGw='; },
            dispose() { this.disposed = true; }
        };
        worlds.push(world);
        return world;
    };
    const revoked = [];
    const context = vm.createContext({
        document, window, ResizeObserver, AbortController,
        URL: { createObjectURL: () => 'blob:saved-frame', revokeObjectURL: url => revoked.push(url) },
        performance: { now: () => now }, console: { warn() {} },
        requestAnimationFrame: callback => { frames.set(++sequence, callback); return sequence; },
        cancelAnimationFrame: id => frames.delete(id),
        setTimeout: callback => { timers.set(++sequence, callback); return sequence; },
        clearTimeout: id => timers.delete(id)
    });
    const module = new vm.SourceTextModule(source, { context });
    await module.link(() => {});
    await module.evaluate();
    const controller = module.namespace.mountMotionPlayer({
        prefix,
        async loadModules() {
            if (failure === 'imports') throw new Error('Module not found');
            return { timeline: { DURATION: duration, FPS: 60, WIDTH: 1920, HEIGHT: 1080, CHAPTERS: chapters }, createExplainer };
        }
    });
    if (!delayed) await controller.ready;
    else await flushAsync();
    return {
        controller, ids, worlds, frames, window, document, chapterButtons, reviewButtons, frameLinks,
        viewport, canvas, downloads, observers, revoked, timers, release, prefix,
        click: suffix => ids.get(suffix).emit('click'),
        step(time) {
            now = time;
            const callbacks = [...frames.values()];
            frames.clear();
            for (const callback of callbacks) callback(time);
        }
    };
}

for (const duration of [15, 30]) {
    test(`${duration}-second player starts paused, respects its own duration, and holds the end`, async () => {
        const player = await host({ duration });
        assert.equal(player.ids.get('play').disabled, false);
        assert.equal(player.ids.get('scrub').max, String(duration));
        assert.equal(player.frames.size, 0);
        assert.deepEqual(player.worlds[0].rendered, [0]);
        await player.click('play');
        player.step(1000);
        assert.equal(player.worlds[0].rendered.at(-1), 1);
        player.step((duration + 1) * 1000);
        assert.equal(player.worlds[0].rendered.at(-1), duration);
        assert.equal(player.frames.size, 0);
        assert.equal(player.ids.get('play').textContent, 'Play again');
        await player.click('play');
        assert.equal(player.worlds[0].rendered.at(-1), 0);
        assert.equal(player.frames.size, 1);
        player.controller.dispose();
    });

    test(`${duration}-second player seeks exact frames, chapter previews, and review stills`, async () => {
        const player = await host({ duration });
        player.ids.get('scrub').value = String(123 / 60);
        await player.ids.get('scrub').emit('input');
        assert.equal(player.worlds[0].rendered.at(-1), 123 / 60);
        await player.chapterButtons[1].emit('click');
        assert.equal(player.worlds[0].rendered.at(-1), duration === 30 ? 5 : 4.8);
        assert.equal(player.chapterButtons[1].attributes['aria-current'], 'step');
        await player.reviewButtons.at(-1).emit('click');
        assert.equal(player.worlds[0].rendered.at(-1), duration === 30 ? 28 : 14.4);
        assert.equal(player.frames.size, 0);
        assert.match(player.ids.get('scrub').attributes['aria-valuetext'], new RegExp(`of ${duration} seconds`));
        await player.click('save-frame');
        assert.equal(player.downloads[0].download, `${player.prefix}-frame-${duration === 30 ? '1680' : '0864'}.png`);
        await player.canvas.emit('keydown', { key: 'End' });
        await player.click('save-frame');
        assert.equal(player.downloads[1].download, `${player.prefix}-frame-${duration === 30 ? '1799' : '0899'}.png`);
        player.controller.dispose();
    });
}

test('keyboard and hidden-tab handling pause without losing position', async () => {
    const player = await host({ duration: 30 });
    await player.canvas.emit('keydown', { key: ' ' });
    player.step(2750);
    player.document.hidden = true;
    await player.document.emit('visibilitychange');
    assert.equal(player.frames.size, 0);
    assert.equal(player.worlds[0].rendered.at(-1), 2.75);
    player.document.hidden = false;
    await player.canvas.emit('keydown', { key: 'ArrowRight' });
    assert.equal(player.worlds[0].rendered.at(-1), 3.25);
    await player.click('replay');
    assert.equal(player.worlds[0].rendered.at(-1), 0);
    player.controller.dispose();
});

test('watermark link follows the rendered image through normal, letterboxed, and mobile layouts', async () => {
    const player = await host({ duration: 30 });
    const link = player.frameLinks[0];
    assert.equal(link.hidden, false);
    assert.equal(link.style.left, '330px');
    assert.equal(link.style.top, '478px');
    assert.equal(link.style.width, '300px');
    assert.equal(link.style.height, '44px');

    // A square fullscreen canvas contains a vertically centered 960×540 image.
    player.canvas.bounds = player.viewport.bounds = { left: 0, top: 0, width: 960, height: 960 };
    await player.click('fullscreen');
    assert.equal(link.style.top, '688px');
    assert.equal(link.style.left, '330px');
    assert.equal(player.ids.get('fullscreen').textContent, 'Exit fullscreen');

    // A wide fullscreen canvas contains a horizontally centered 1422×800 image.
    player.canvas.bounds = player.viewport.bounds = { left: 0, top: 0, width: 1920, height: 800 };
    player.observers[0].callback();
    assert(Math.abs(parseFloat(link.style.left) + parseFloat(link.style.width) / 2 - 960) < .001);
    assert(Math.abs(parseFloat(link.style.top) + parseFloat(link.style.height) / 2 - 1000 * 800 / 1080) < .001);

    player.canvas.bounds = player.viewport.bounds = { left: 0, top: 0, width: 320, height: 180 };
    await player.window.emit('resize');
    assert.equal(link.style.height, '44px');
    assert.equal(link.style.top, '136px');
    assert(parseFloat(link.style.left) >= 0);
    assert(parseFloat(link.style.left) + parseFloat(link.style.width) <= 320);
    assert.equal(link.href, 'https://www.DecisionIntelligenceBook.ai');
    player.controller.dispose();
});

test('back-forward restoration rebuilds a paused world and restores the link observer', async () => {
    const player = await host({ duration: 30 });
    player.controller.seek(22);
    await player.window.emit('pagehide', { persisted: true });
    assert.equal(player.worlds[0].disposed, true);
    assert.equal(player.frameLinks[0].hidden, true);
    assert.equal(player.observers[0].observed.size, 0);
    await player.window.emit('pageshow', { persisted: true });
    await player.controller.ready;
    assert.equal(player.worlds.length, 2);
    assert.equal(player.worlds[1].rendered.at(-1), 22);
    assert.equal(player.frames.size, 0);
    assert.equal(player.frameLinks[0].hidden, false);
    assert.equal(player.observers[0].observed.size, 2);
    player.controller.dispose();
});

test('paused context loss and rendering failures preserve the outline fallback and release resources', async () => {
    const player = await host({ duration: 30 });
    await player.canvas.emit('webglcontextlost');
    assert.equal(player.worlds[0].disposed, true);
    assert.equal(player.ids.get('play').disabled, true);
    assert.equal(player.frameLinks[0].hidden, true);
    assert.equal(player.canvas.hidden, true);
    assert.match(player.ids.get('status').textContent, /unavailable/);
    player.controller.dispose();
    for (const failure of ['imports', 'initialize', 'render']) {
        const failed = await host({ duration: 30, failure });
        assert.equal(await failed.controller.ready, false);
        assert.equal(failed.ids.get('play').disabled, true);
        assert.equal(failed.frameLinks[0].hidden, true);
        assert.match(failed.ids.get('status').textContent, /unavailable/);
        failed.controller.dispose();
    }
});

test('a renderer completing after page disposal is released instead of mounted', async () => {
    const player = await host({ duration: 30, delayed: true });
    player.controller.dispose();
    player.release();
    assert.equal(await player.controller.ready, false);
    assert.equal(player.worlds[0].disposed, true);
    assert.equal(player.ids.get('play').disabled, true);
});

test('disposal releases PNG URLs, timers, observers, and event listeners', async () => {
    const player = await host({ duration: 30, blob: true });
    await player.click('save-frame');
    assert.equal(player.timers.size, 1);
    player.controller.dispose();
    player.controller.dispose();
    assert.deepEqual(player.revoked, ['blob:saved-frame']);
    assert.equal(player.timers.size, 0);
    assert.equal(player.observers[0].observed.size, 0);
    await player.click('play');
    assert.equal(player.frames.size, 0);
    assert.equal(player.worlds[0].disposed, true);
});

test('fullscreen rejection leaves playback available', async () => {
    const player = await host({ duration: 30, failure: 'fullscreen' });
    await player.click('fullscreen');
    assert.match(player.ids.get('control-status').textContent, /Fullscreen is unavailable/);
    assert.equal(player.ids.get('play').disabled, false);
    player.controller.dispose();
});
